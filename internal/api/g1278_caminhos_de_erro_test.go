package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"opdeals/internal/mercadopago"
	"opdeals/internal/shipping"
)

// G1278: os caminhos de erro da compra que não tinham teste. A falta de resposta da
// Melhor Envio está em internal/shipping (TestQuoteNoAnswerIsCarrierFailure) e o erro
// de leitura na junção em TestOrderJoinReadErrorIsInternal.

// Outro comprador (outro CPF e outro e-mail) não junta no pedido pago de alguém, e a
// resposta não mostra nada do pedido dele.
func TestOrderJoinRefusesSomeoneElsesOrder(t *testing.T) {
	f := checkoutServer(t)
	first := f.createOrder(t)
	f.gw.payments[8] = mercadopago.Payment{ID: 8, Status: "approved", ExternalReference: first.ID, AmountBRL: 512}
	f.webhook(t, "8", testWebhookSecret)
	join := func(buyer map[string]string) (int, string) {
		t.Helper()
		body := validOrderBody(1, 25000)
		delete(body, "address")
		body["buyer"] = buyer
		body["shipping"] = map[string]interface{}{"serviceID": shipping.JoinServiceID, "priceBRL": 0, "joinOrder": first.Number}
		rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
		return rec.Code, rec.Body.String()
	}

	code, out := join(map[string]string{"name": "Bia Lima", "email": "bia@example.com", "phone": "(21) 98888-7777", "cpf": "111.444.777-35"})
	if code != http.StatusConflict || strings.TrimSpace(out) != `{"error":"join_not_found"}` {
		t.Fatalf("outro comprador: %d %s", code, out)
	}
	if all, _ := f.s.Checkout.Orders.List(); len(all) != 1 {
		t.Fatalf("a recusa gravou pedido: %d pedidos", len(all))
	}
	// A regra de hoje: basta o CPF ou o e-mail do pedido pago.
	if code, out := join(map[string]string{"name": "Ana Souza", "email": "outro@example.com", "phone": "(11) 99999-8888", "cpf": "529.982.247-25"}); code != http.StatusOK {
		t.Fatalf("mesmo CPF, outro e-mail: %d %s", code, out)
	}
}

// Cotação em que nenhum item existe mais: 409 out_of_stock com as faltas, sem frete.
func TestShippingQuoteNoLineLeftIsOutOfStock(t *testing.T) {
	f := checkoutServer(t)
	gone := "single|onepiece|sumiu|op01-001||"
	rec := f.do(t, http.MethodPost, "/api/shipping/quote", map[string]any{
		"cep": "01310-100", "lines": []map[string]any{{"sku": gone, "qty": 1, "unitCents": 1000}},
	}, storefrontHeaders())
	want := `{"error":"out_of_stock","lines":[{"sku":"` + gone + `","available":0}]}`
	if rec.Code != http.StatusConflict || strings.TrimSpace(rec.Body.String()) != want {
		t.Fatalf("%d %s", rec.Code, rec.Body.String())
	}
	if f.quoter.products != nil {
		t.Fatalf("cotou frete sem item: %+v", f.quoter.products)
	}
}

// Carrinho vazio: 400 "carrinho vazio" na cotação e no pedido, sem gravar pedido.
func TestEmptyCartIsRefused(t *testing.T) {
	f := checkoutServer(t)
	for _, path := range []string{"/api/shipping/quote", "/api/orders"} {
		body := validOrderBody(1, 25000)
		body["cep"] = "01310-100"
		body["lines"] = []map[string]any{}
		rec := f.do(t, http.MethodPost, path, body, storefrontHeaders())
		var out struct {
			Error string `json:"error"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		if rec.Code != http.StatusBadRequest || out.Error != "carrinho vazio" {
			t.Fatalf("%s: %d %s", path, rec.Code, rec.Body.String())
		}
	}
	if all, _ := f.s.Checkout.Orders.List(); len(all) != 0 {
		t.Fatalf("pedido gravado: %d", len(all))
	}
}

// Sem a chave do site, o checkout está desligado (503). Chave errada: 401.
func TestStorefrontTokenGuardsCheckout(t *testing.T) {
	for _, path := range []string{"/api/shipping/quote", "/api/orders"} {
		f := checkoutServer(t)
		if rec := f.do(t, http.MethodPost, path, quoteBody("01310-100", 1), map[string]string{"X-Storefront-Token": "errada"}); rec.Code != http.StatusUnauthorized {
			t.Fatalf("%s, chave errada: %d %s", path, rec.Code, rec.Body.String())
		}
		f.s.Checkout.StorefrontToken = ""
		rec := f.do(t, http.MethodPost, path, quoteBody("01310-100", 1), storefrontHeaders())
		if rec.Code != http.StatusServiceUnavailable || !strings.Contains(rec.Body.String(), "checkout desligado") {
			t.Fatalf("%s, sem chave: %d %s", path, rec.Code, rec.Body.String())
		}
		if f.quoter.products != nil {
			t.Fatalf("%s: cotou frete sem chave", path)
		}
	}
}
