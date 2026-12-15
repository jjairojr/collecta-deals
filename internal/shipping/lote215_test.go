package shipping

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

// Lote 215 (G690): o erro da cotação vai para o log, então não leva o CEP nem texto da
// resposta. Ficam o código HTTP, o tipo da falha e os campos recusados conhecidos.

const (
	lote215Dashed = "69000-222"
	lote215Marker = "TEXTO-DA-TRANSPORTADORA"
)

func noLeak(t *testing.T, text string) {
	t.Helper()
	for _, secret := range []string{lote212To, lote215Dashed, "69000", lote212From, "74000", lote215Marker, lote212Token, "cliente-item", "http://", "127.0.0.1"} {
		if strings.Contains(text, secret) {
			t.Fatalf("vazou %q em %q", secret, text)
		}
	}
}

func lote215Quote(ctx context.Context, base string, timeout time.Duration) ([]Service, error) {
	m := NewMelhorEnvio(base, lote212Token, "loja@example.com")
	m.http.Timeout = timeout
	return m.Quote(ctx, lote212From, lote212To, []Product{{ID: "cliente-item", Width: 16, Height: 4, Length: 24, Weight: 0.1, Quantity: 1}})
}

func TestLote215AnswerTextStaysOutOfTheError(t *testing.T) {
	text := lote215Marker + " CEP " + lote212To + " e " + lote215Dashed
	for name, tc := range map[string]struct {
		status     int
		body, want string
	}{
		"fora do ar":                {503, "<html>" + text + "</html>", "melhor envio: HTTP 503"},
		"chave recusada":            {401, `{"message":"` + text + `"}`, "melhor envio: HTTP 401"},
		"errors fora da validação":  {500, `{"errors":{"services":["` + text + `"]}}`, "melhor envio: HTTP 500"},
		"validação sem errors":      {422, `{"message":"` + text + `"}`, "melhor envio: HTTP 422"},
		"validação ilegível":        {422, text, "melhor envio: HTTP 422"},
		"CEP de origem":             {422, `{"errors":{"postal_code":["cep_origem ` + text + `"]}}`, "melhor envio: HTTP 422, campos recusados: postal_code"},
		"itens, sem repetir":        {422, `{"errors":{"products.1.weight":["` + text + `"],"products.0.weight":["x"],"from.postal_code":["y"]}}`, "melhor envio: HTTP 422, campos recusados: from.postal_code, products.weight"},
		"CEP no nome do campo":      {422, `{"errors":{"cep ` + lote215Dashed + `":["x"],"` + lote212To + `":["x"],"to.` + lote215Dashed + `":["x"],"` + lote215Marker + `":["x"]}}`, "melhor envio: HTTP 422, campos recusados: outro"},
		"não é JSON":                {200, text, "melhor envio: HTTP 200, resposta ilegível"},
		"objeto no lugar da lista":  {200, `{"message":"` + text + `"}`, "melhor envio: HTTP 200, resposta ilegível"},
		"preço com texto":           {200, `[{"id":1,"price":"` + text + `"}]`, "melhor envio: HTTP 200, resposta ilegível"},
		"prazo com o CEP":           {200, `[{"id":1,"price":"10.00","delivery_time":"` + lote215Dashed + `"}]`, "melhor envio: HTTP 200, resposta ilegível"},
		"número do serviço com CEP": {200, `[{"id":"` + lote212To + `","price":"10.00"}]`, "melhor envio: HTTP 200, resposta ilegível"},
	} {
		t.Run(name, func(t *testing.T) {
			got, err, logs := quoteLogged(t, tc.status, tc.body)
			if err == nil || got != nil || errors.Is(err, ErrCEP) {
				t.Fatalf("cotação = %+v, %v; quero falha", got, err)
			}
			if err.Error() != tc.want {
				t.Fatalf("erro = %q; quero %q", err, tc.want)
			}
			noLeak(t, fmt.Sprintf("%v %+v %#v", err, err, err)+logs)
		})
	}
}

func TestLote215RefusedCEPStaysErrCEP(t *testing.T) {
	for name, body := range map[string]string{
		"to.postal_code": `{"errors":{"to.postal_code":["CEP ` + lote215Dashed + `"]}}`,
		"cep_destino":    `{"errors":{"postal_code":["cep_destino ` + lote212To + `"],"services":["x"]}}`,
	} {
		t.Run(name, func(t *testing.T) {
			got, err, _ := quoteLogged(t, http.StatusUnprocessableEntity, body)
			if err != ErrCEP || got != nil {
				t.Fatalf("cotação = %+v, %v; quero ErrCEP", got, err)
			}
			noLeak(t, err.Error())
		})
	}
}

func TestLote215ConnectionErrorSaysOnlyTheKind(t *testing.T) {
	wait := make(chan struct{})
	defer close(wait)
	serve := func(h http.HandlerFunc) string {
		srv := httptest.NewServer(h)
		t.Cleanup(srv.Close)
		return srv.URL
	}
	closed := httptest.NewServer(http.NotFoundHandler())
	closed.Close()
	// O endereço para onde a resposta manda pode levar o CEP, e o Go o escreve no erro.
	away := func(host string) string {
		return serve(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Location", host+"/"+lote212To+"?cep="+url.QueryEscape(lote215Dashed)+"&x="+lote215Marker)
			w.WriteHeader(http.StatusTemporaryRedirect)
		})
	}
	hang := func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-wait:
		case <-r.Context().Done():
		}
	}
	gone, cancel := context.WithCancel(context.Background())
	cancel()

	for name, tc := range map[string]struct {
		ctx     context.Context
		base    string
		timeout time.Duration
		want    string
	}{
		"fora do ar":             {context.Background(), closed.URL, time.Second, "falha de conexão"},
		"manda para outro lugar": {context.Background(), away(closed.URL), time.Second, "falha de conexão"},
		"nome que não existe":    {context.Background(), away("http://frete.invalid"), 5 * time.Second, "servidor não encontrado"},
		"demora":                 {context.Background(), serve(hang), 50 * time.Millisecond, "tempo esgotado"},
		"para no meio e demora": {context.Background(), serve(func(w http.ResponseWriter, r *http.Request) {
			_, _ = io.WriteString(w, `[{"name":"`+lote212To)
			w.(http.Flusher).Flush()
			hang(w, r)
		}), 80 * time.Millisecond, "tempo esgotado"},
		"cortada": {context.Background(), serve(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Length", "500")
			_, _ = io.WriteString(w, `[{"name":"`+lote212To)
		}), time.Second, "resposta cortada"},
		"cliente saiu": {gone, serve(hang), time.Second, "cotação cancelada antes da resposta"},
	} {
		t.Run(name, func(t *testing.T) {
			got, err := lote215Quote(tc.ctx, tc.base, tc.timeout)
			if err == nil || got != nil || err.Error() != "melhor envio: "+tc.want {
				t.Fatalf("cotação = %+v, %v; quero %q", got, err, tc.want)
			}
			noLeak(t, fmt.Sprintf("%v %+v %#v", err, err, err))
		})
	}
}
