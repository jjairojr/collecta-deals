package api

import (
	"net/http"
	"testing"

	"opdeals/internal/orders"
)

// G586, mutante M5 do CEO: o 200 sem assinatura vale só quando o próprio endereço diz
// topic=payment. Se o tópico vem só do corpo (?id=N e type=payment no JSON), o aviso não
// é o formato antigo inteiro e segue recusado com 401, sem gravar e sem ler o Mercado Pago.
func TestFeedNoticeNeedsTopicInQuery(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	f.gw.payments[71] = cardPayment(71, o.ID, "approved", "accredited", 1)
	cases := []struct {
		name string
		path string
		body interface{}
	}{
		{"id no endereço, tipo e id no corpo", "/api/orders/mp-webhook?id=71", map[string]interface{}{"type": "payment", "data": map[string]string{"id": "71"}}},
		{"id no endereço, só o tipo no corpo", "/api/orders/mp-webhook?id=71", map[string]interface{}{"type": "payment"}},
		{"tópico vazio no endereço", "/api/orders/mp-webhook?topic=&id=71", map[string]interface{}{"type": "payment"}},
	}
	for _, c := range cases {
		if rec := f.do(t, http.MethodPost, c.path, c.body, nil); rec.Code != http.StatusUnauthorized {
			t.Fatalf("%s: código %d %q, quer 401", c.name, rec.Code, rec.Body.String())
		}
	}
	if got := f.order(t, o.ID); got.Status != orders.StatusPending || len(got.MP.Attempts) != 0 || f.gw.gets != 0 {
		t.Fatalf("aviso sem tópico no endereço mudou o pedido: %+v, %d leituras", got.MP, f.gw.gets)
	}
}
