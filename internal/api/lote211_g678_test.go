package api

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

type uns struct{}

func (uns) Read(p []byte) (int, error) {
	for i := range p {
		p[i] = '1'
	}
	return len(p), nil
}

type contaLidos struct {
	r io.Reader
	n int
}

func (c *contaLidos) Read(p []byte) (int, error) {
	n, err := c.r.Read(p)
	c.n += n
	return n, err
}

// Corpo grande sem assinatura: o servidor para no limite e recusa.
func TestCorpoDoAvisoTemLimite(t *testing.T) {
	f := checkoutServer(t)
	c := &contaLidos{r: io.MultiReader(strings.NewReader(`{"data":{"id":"`), io.LimitReader(uns{}, 8<<20), strings.NewReader(`"}}`))}
	rec := httptest.NewRecorder()
	f.s.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/orders/mp-webhook?type=payment", c))
	if rec.Code != http.StatusUnauthorized {
		t.Errorf("HTTP %d, quero 401", rec.Code)
	}
	if c.n > webhookBodyLimit+1 {
		t.Errorf("leu %d bytes, o limite é %d", c.n, webhookBodyLimit)
	}
}

// Os avisos do Mercado Pago, novos e antigos, continuam valendo. O último tem um corpo acima
// do limite: com o número no endereço e a assinatura certa, o pagamento não se perde.
func TestAvisosNormaisSeguemAceitos(t *testing.T) {
	novo := `{"action":"payment.updated","api_version":"v1","data":{"id":"9001"},"date_created":"2026-12-15T09:00:00Z","id":123456,"live_mode":true,"type":"payment","user_id":"42"}`
	for nome, c := range map[string]struct{ query, body string }{
		"novo":                  {"?type=payment&data.id=9001", novo},
		"novo só no corpo":      {"", novo},
		"antigo":                {"?topic=payment&id=9001", `{"resource":"9001","topic":"payment"}`},
		"antigo sem corpo":      {"?topic=payment&id=9001", ""},
		"novo com corpo enorme": {"?type=payment&data.id=9001", fmt.Sprintf(`{"lixo":"%s"}`, strings.Repeat("1", 2*webhookBodyLimit))},
	} {
		t.Run(nome, func(t *testing.T) {
			f := checkoutServer(t)
			o := f.createOrder(t)
			f.gw.payments[9001] = mercadopago.Payment{ID: 9001, Status: "approved", ExternalReference: o.ID, AmountBRL: o.Totals.TotalBRL, Method: "pix", Type: "bank_transfer"}
			req := httptest.NewRequest(http.MethodPost, "/api/orders/mp-webhook"+c.query, strings.NewReader(c.body))
			req.Header.Set("x-signature", signature("9001", "req-1", testWebhookSecret))
			req.Header.Set("x-request-id", "req-1")
			rec := httptest.NewRecorder()
			f.s.Handler().ServeHTTP(rec, req)
			cur, err := f.s.Checkout.Orders.Get(o.ID)
			if err != nil || rec.Code != http.StatusOK || cur.Status != orders.StatusPaid {
				t.Fatalf("HTTP %d, pedido %s, erro %v", rec.Code, cur.Status, err)
			}
		})
	}
}
