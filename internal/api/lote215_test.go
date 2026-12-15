package api

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"opdeals/internal/shipping"
)

// Lote 215 (G690): a cotação que falha não leva o CEP do cliente ao log, e quem compra
// recebe a mesma resposta de antes.
func TestLote215CEPStaysOutOfTheLog(t *testing.T) {
	const plain, dashed = "69000222", "69000-222"
	text := "CEP " + plain + " e " + dashed
	for name, tc := range map[string]struct {
		status        int
		body, logged  string
		carriersFails bool
	}{
		"fora do ar":         {503, text, "[CHECKOUT] frete: melhor envio: HTTP 503\n", true},
		"CEP de origem":      {422, `{"errors":{"postal_code":["cep_origem ` + text + `"]}}`, "[CHECKOUT] frete: melhor envio: HTTP 422, campos recusados: postal_code\n", true},
		"resposta ilegível":  {200, text, "[CHECKOUT] frete: melhor envio: HTTP 200, resposta ilegível\n", true},
		"CEP recusado":       {422, `{"errors":{"postal_code":["cep_destino ` + text + `"]}}`, "[CHECKOUT] frete: cep recusado pela transportadora\n", false},
		"não entrega no CEP": {200, `[{"id":1,"error":"` + text + `"}]`, "", false},
	} {
		for _, cep := range []string{plain, dashed} {
			t.Run(name+" "+cep, func(t *testing.T) {
				asked := ""
				srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					raw, _ := io.ReadAll(r.Body)
					asked = string(raw)
					w.WriteHeader(tc.status)
					_, _ = io.WriteString(w, tc.body)
				}))
				defer srv.Close()
				f := checkoutServer(t)
				f.s.Checkout.Quoter = shipping.NewMelhorEnvio(srv.URL, "chave", "loja@example.com")

				var rec *httptest.ResponseRecorder
				out := captureStdout(t, func() {
					rec = f.do(t, http.MethodPost, "/api/shipping/quote", map[string]any{
						"cep": cep, "lines": []map[string]any{{"sku": teachSKU, "qty": 1, "unitCents": 25000}},
					}, storefrontHeaders())
				})
				if !strings.Contains(asked, plain) {
					t.Fatalf("a transportadora tem de receber o CEP: %s", asked)
				}
				if out != tc.logged {
					t.Fatalf("log = %q; quero %q", out, tc.logged)
				}

				want := map[string]any{"services": []shipping.Service{shipping.Pickup(), shipping.Join()}}
				if tc.carriersFails {
					want["carriersFailed"] = true
				}
				body, _ := json.Marshal(want)
				if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != string(body) {
					t.Fatalf("resposta = %d %s; quero %s", rec.Code, rec.Body.String(), body)
				}
			})
		}
	}
}
