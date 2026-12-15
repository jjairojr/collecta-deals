package shipping

import (
	"bytes"
	"context"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
)

const (
	lote212From  = "74000111"
	lote212To    = "69000222"
	lote212Token = "chave-secreta-212"
)

// quoteLogged cota contra uma resposta pronta e devolve também o que foi para o log.
func quoteLogged(t *testing.T, status int, body string) ([]Service, error, string) {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}))
	defer srv.Close()
	var logs bytes.Buffer
	prev, flags := log.Writer(), log.Flags()
	log.SetOutput(&logs)
	log.SetFlags(0)
	defer func() { log.SetOutput(prev); log.SetFlags(flags) }()
	got, err := NewMelhorEnvio(srv.URL, lote212Token, "loja@example.com").Quote(context.Background(), lote212From, lote212To,
		[]Product{{ID: "cliente-item", Width: 16, Height: 4, Length: 24, Weight: 0.1, InsuranceValue: 98.76, Quantity: 1}})
	return got, err, logs.String()
}

// Lote 212 (G681): o log mostra price, custom_price e discount por serviço, e a lista,
// os preços e a ordem da cotação continuam os mesmos.
func TestLote212LogsPricesAndKeepsQuote(t *testing.T) {
	pac := Service{ID: 1, Name: "PAC", Company: "Correios", PriceBRL: 19.9, DeliveryDays: 8}
	sedex := Service{ID: 2, Name: "SEDEX", Company: "Correios", PriceBRL: 35.1, DeliveryDays: 3}
	mini := Service{ID: 17, Name: "Mini Envios", Company: "Correios", PriceBRL: 12, DeliveryDays: 9}
	for _, tc := range []struct {
		name, body string
		want       []Service
		line       string
	}{
		{
			"com e sem custom_price, e um serviço com erro",
			`[{"id":1,"name":"PAC","price":"21.50","custom_price":"19.90","discount":"1.60","delivery_time":8,"company":{"name":"Correios"}},
			  {"id":2,"name":"SEDEX","price":35.1,"custom_price":35.10,"discount":0,"delivery_time":3,"company":{"name":"Correios"}},
			  {"id":17,"name":"Mini Envios","price":"12.00","delivery_time":9,"company":{"name":"Correios"}},
			  {"id":3,"name":".Package","error":"CEP 69000222 fora da área"}]`,
			[]Service{mini, pac, sedex},
			"melhor envio: PAC price=21.50 custom_price=19.90 discount=1.60; SEDEX price=35.10 custom_price=35.10 discount=0.00; Mini Envios price=12.00 custom_price=ausente discount=ausente; .Package price=ausente custom_price=ausente discount=ausente\n",
		},
		{
			"conta com acréscimo",
			`[{"id":1,"name":"PAC","price":"16.05","custom_price":"19.90","discount":"-3.85","delivery_time":8,"company":{"name":"Correios"}}]`,
			[]Service{pac},
			"melhor envio: PAC price=16.05 custom_price=19.90 discount=-3.85\n",
		},
		{
			"discount fora do formato não derruba nem é copiado",
			`[{"id":1,"name":"PAC","price":"21.50","custom_price":"19.90","discount":{"cep":"69000222"},"delivery_time":8,"company":{"name":"Correios"}},
			  {"id":2,"name":"SEDEX","price":"35.10","discount":"69000-222","delivery_time":3,"company":{"name":"Correios"}},
			  {"id":17,"name":"Mini Envios","price":"12.00","custom_price":null,"discount":69000222,"delivery_time":9,"company":{"name":"Correios"}}]`,
			[]Service{mini, pac, sedex},
			"melhor envio: PAC price=21.50 custom_price=19.90 discount=invalido; SEDEX price=35.10 custom_price=ausente discount=invalido; Mini Envios price=12.00 custom_price=ausente discount=invalido\n",
		},
		{
			"nome fora do esperado não vai para o log",
			`[{"id":69000222,"name":"CEP 69000222","price":"19.90","discount":"NaN","delivery_time":8,"company":{"name":"69000222"}}]`,
			[]Service{{ID: 69000222, Name: "CEP 69000222", Company: "69000222", PriceBRL: 19.9, DeliveryDays: 8}},
			"melhor envio: outro price=19.90 custom_price=ausente discount=invalido\n",
		},
		{"nenhum serviço", `[]`, []Service{}, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err, line := quoteLogged(t, http.StatusOK, tc.body)
			if err != nil || !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("cotação = %+v, %v; quero %+v", got, err, tc.want)
			}
			if line != tc.line {
				t.Fatalf("log = %q\nquero %q", line, tc.line)
			}
			noSecrets(t, line)
		})
	}
}

// Resposta com erro segue dando o mesmo erro, sem linha de preço no log.
func TestLote212FailureLogsNothing(t *testing.T) {
	for _, tc := range []struct {
		status int
		body   string
	}{
		{422, `{"errors":{"postal_code":["O campo cep_destino está invalido"]}}`},
		{401, `{"message":"Unauthenticated."}`},
		{503, `<html>`},
		{200, `<html>`},
		{200, `{"id":1,"price":"10.00"}`},
	} {
		got, err, line := quoteLogged(t, tc.status, tc.body)
		if len(got) != 0 || err == nil || line != "" {
			t.Fatalf("HTTP %d %s: got %v, err %v, log %q", tc.status, tc.body, got, err, line)
		}
	}
}

func TestLote212LineHasALimit(t *testing.T) {
	row := `{"id":1,"name":"PAC","price":"10.00"}`
	_, err, line := quoteLogged(t, http.StatusOK, "["+strings.Repeat(row+",", 500)+row+"]")
	if err != nil || strings.Count(line, "price=10.00") != maxLoggedRows {
		t.Fatalf("err %v, log %q", err, line)
	}
}

func noSecrets(t *testing.T, line string) {
	t.Helper()
	for _, s := range []string{lote212From, lote212To, "69000-222", lote212Token, "Bearer", "cliente-item", "98.76", "loja@example.com"} {
		if strings.Contains(line, s) {
			t.Fatalf("o log tem %q: %q", s, line)
		}
	}
}
