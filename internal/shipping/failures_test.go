package shipping

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func captureLog(t *testing.T) *strings.Builder {
	t.Helper()
	var out strings.Builder
	old := logf
	logf = func(format string, args ...any) (int, error) {
		return fmt.Fprintf(&out, format, args...)
	}
	t.Cleanup(func() { logf = old })
	return &out
}

func TestQuoteLogsFailedServices(t *testing.T) {
	log := captureLog(t)
	body := `[
		{"id":1,"name":"PAC","price":"20.50","company":{"name":"Correios"}},
		{"id":2,"name":"SEDEX","error":"Serviço indisponível para o trecho 04538-132.","company":{"name":"Correios"}},
		{"id":17,"name":"Mini Envios","error":"Peso acima do limite para 74000000","company":{"name":"Correios"}}
	]`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, body)
	}))
	defer srv.Close()
	got, err := NewMelhorEnvio(srv.URL, "t", "loja@example.com").Quote(context.Background(), "74000000", "04538132", nil)
	if err != nil || len(got) != 1 || got[0].ID != 1 || got[0].PriceBRL != 20.5 {
		t.Fatalf("a cotação mudou: %v, %v", got, err)
	}
	want := "[CHECKOUT] frete uf=SP: 2 de 3 serviços com erro: Correios SEDEX: Serviço indisponível para o trecho ….; Correios Mini Envios: Peso acima do limite para …\n"
	if log.String() != want {
		t.Fatalf("log = %q", log.String())
	}
	for _, private := range []string{"04538", "132", "74000000", "loja@example.com"} {
		if strings.Contains(log.String(), private) {
			t.Fatalf("o log mostra %q: %s", private, log)
		}
	}
}

func TestQuoteWithoutFailuresLogsNothing(t *testing.T) {
	log := captureLog(t)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, `[{"id":1,"name":"PAC","price":"20.50","company":{"name":"Correios"}}]`)
	}))
	defer srv.Close()
	if _, err := NewMelhorEnvio(srv.URL, "t", "loja@example.com").Quote(context.Background(), "74000000", "04538132", nil); err != nil {
		t.Fatal(err)
	}
	if log.Len() != 0 {
		t.Fatalf("log sem falha = %q", log.String())
	}
}

func TestCleanFailure(t *testing.T) {
	for in, want := range map[string]string{
		"CEP 04538-132 fora da área":  "CEP … fora da área",
		"CEP 04538132 fora da área":   "CEP … fora da área",
		"pedido 123456 recusado":      "pedido … recusado",
		"prazo de 3 dias\n  excedido": "prazo de 3 dias excedido",
	} {
		if got := cleanFailure(in); got != want {
			t.Fatalf("cleanFailure(%q) = %q, quer %q", in, got, want)
		}
	}
	long := cleanFailure(strings.Repeat("á", 300))
	if n := len([]rune(long)); n != failureTextMax+1 || !strings.HasSuffix(long, "…") {
		t.Fatalf("texto longo com %d letras", n)
	}
}

// G895: a linha dos serviços em erro começa pela UF de destino e nunca traz o CEP.
func TestQuoteFailuresUF(t *testing.T) {
	rows := []calculateResponse{{ID: 1, Name: "PAC"}, {ID: 17, Name: "Mini Envios", Error: "Dimensões inválidas"}}
	for cep, want := range map[string]string{
		"74180015": "uf=GO: 1 de 2 serviços com erro: Mini Envios: Dimensões inválidas",
		"01310100": "uf=SP: 1 de 2 serviços com erro: Mini Envios: Dimensões inválidas",
		"7418001":  "uf=-: 1 de 2 serviços com erro: Mini Envios: Dimensões inválidas",
		"":         "uf=-: 1 de 2 serviços com erro: Mini Envios: Dimensões inválidas",
	} {
		got := quoteFailures(cep, rows)
		if got != want {
			t.Fatalf("%q: %q, quer %q", cep, got, want)
		}
		if cep != "" && strings.Contains(got, cep[:5]) {
			t.Fatalf("a linha mostra o CEP: %q", got)
		}
	}
}

func TestUF(t *testing.T) {
	for cep, want := range map[string]string{
		"01310100": "SP", "74180015": "GO", "73000000": "DF", "00999999": "invalido",
		"78900000": "desconhecida", "0131a100": "-", "": "-",
	} {
		if got := UF(cep); got != want {
			t.Errorf("UF(%q) = %q, quer %q", cep, got, want)
		}
	}
}
