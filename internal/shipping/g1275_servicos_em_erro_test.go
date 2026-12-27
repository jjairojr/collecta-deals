package shipping

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

// G1275: com todos os serviços em erro passageiro, a cotação é falha da transportadora
// (não ErrCEP), e o site oferece tentar de novo em vez de "Confira o CEP". Recusa do
// trecho ou do pacote continua sendo lista vazia sem erro, como no teste
// "não entrega no cep" de TestQuoteTellsCarrierFailureFromBadCEP.
func TestQuoteAllServicesFailingIsCarrierFailure(t *testing.T) {
	quiet := logf
	logf = func(string, ...any) (int, error) { return 0, nil }
	defer func() { logf = quiet }()

	for _, tc := range []struct {
		name     string
		body     string
		fails    bool
		services int
	}{
		{"4 de 4 temporariamente indisponível", `[
			{"id":1,"name":"PAC","company":{"name":"Correios"},"error":"Serviço temporariamente indisponível."},
			{"id":2,"name":"SEDEX","company":{"name":"Correios"},"error":"Serviço temporariamente indisponível."},
			{"id":17,"name":"Mini Envios","company":{"name":"Correios"},"error":"Serviço temporariamente indisponível."},
			{"id":3,"name":".Package","company":{"name":"Jadlog"},"error":"Erro ao calcular."}]`, true, 0},
		{"trecho recusado e 1 passageiro", `[
			{"id":1,"name":"PAC","error":"Transportadora não atende este trecho."},
			{"id":17,"name":"Mini Envios","error":"Transportadora não atende este trecho."},
			{"id":2,"name":"SEDEX","error":"Serviço temporariamente indisponível."}]`, true, 0},
		{"texto desconhecido", `[{"id":2,"name":"SEDEX","error":"Erro interno."}]`, true, 0},
		{"só trecho recusado", `[
			{"id":1,"name":"PAC","error":"Transportadora não atende este trecho."},
			{"id":2,"name":"SEDEX","error":"Serviço indisponível para o trecho."}]`, false, 0},
		{"só pacote recusado", `[
			{"id":17,"name":"Mini Envios","error":"O valor segurado ultrapassa o limite."},
			{"id":3,"name":".Package","error":"As dimensões ultrapassam o limite."}]`, false, 0},
		{"1 serviço bom e o resto passageiro", `[
			{"id":1,"name":"PAC","error":"Serviço temporariamente indisponível."},
			{"id":2,"name":"SEDEX","price":"35.10","delivery_time":3,"company":{"name":"Correios"}}]`, false, 1},
		{"lista vazia", `[]`, false, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				_, _ = io.WriteString(w, tc.body)
			}))
			defer srv.Close()
			got, err := NewMelhorEnvio(srv.URL, "t", "loja@example.com").Quote(context.Background(), "74000000", "01310100", nil)
			if (err != nil) != tc.fails || len(got) != tc.services {
				t.Fatalf("got %+v, err %v", got, err)
			}
			if tc.fails && (errors.Is(err, ErrCEP) || !errors.Is(err, ErrServicesFailed)) {
				t.Fatalf("erro %v: quer ErrServicesFailed, sem ErrCEP", err)
			}
		})
	}
}
