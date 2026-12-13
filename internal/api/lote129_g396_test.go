package api

// Lote 129, G396: a nova tentativa junta a nota às que existem e não cancela
// pedido com pagamento aprovado. O primeiro teste é o da rodada do Dash de 11/12
// à noite: falhava na main b1fba28.

import (
	"net/http"
	"strings"
	"testing"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// G396: a nova tentativa do mesmo comprador junta a nota às que o pedido já
// tem e não cancela o pedido que tem pagamento aprovado (de valor errado).
func TestRodadaNovaTentativaGuardaNotaEPedidoComPagamentoAprovado(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	f.gw.payments[9005] = mercadopago.Payment{ID: 9005, Status: "approved", ExternalReference: o.ID, AmountBRL: o.Totals.TotalBRL - 10, Method: "pix", Type: "bank_transfer"}
	f.notify(t, 9005)
	cur, _ := f.s.Checkout.Orders.Get(o.ID)
	if cur.Status != orders.StatusFailed || !strings.Contains(cur.Notes, "difere") {
		t.Fatalf("preparo: %s %q", cur.Status, cur.Notes)
	}
	rec := f.do(t, http.MethodPost, "/api/orders", validOrderBody(1, 25000), storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("novo pedido: %d %s", rec.Code, rec.Body)
	}
	cur, _ = f.s.Checkout.Orders.Get(o.ID)
	t.Logf("pedido #%d: %s, notas %q", cur.Number, cur.Status, cur.Notes)
	if !strings.Contains(cur.Notes, "difere") {
		t.Errorf("a nota do pagamento aprovado com valor errado sumiu")
	}
	if cur.Status != orders.StatusFailed {
		t.Errorf("pedido com pagamento aprovado (valor errado) ficou %s; quero failed", cur.Status)
	}
}

// G396, o outro lado: pedido só com recusa continua sendo trocado pela nova
// tentativa, e a nota que ele já tinha fica junto da nova.
func TestNovaTentativaCancelaRecusadoEGuardaNotaAntiga(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	if _, err := f.s.Checkout.Orders.Update(o.ID, func(o *orders.Order) { o.Notes = "nota antiga" }); err != nil {
		t.Fatal(err)
	}
	f.gw.payments[9006] = mercadopago.Payment{ID: 9006, Status: "rejected", StatusDetail: "cc_rejected_other_reason", ExternalReference: o.ID, AmountBRL: o.Totals.TotalBRL, Method: "visa", Type: "credit_card"}
	f.notify(t, 9006)
	cur, _ := f.s.Checkout.Orders.Get(o.ID)
	if cur.Status != orders.StatusFailed {
		t.Fatalf("preparo: %s", cur.Status)
	}
	rec := f.do(t, http.MethodPost, "/api/orders", validOrderBody(1, 25000), storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("novo pedido: %d %s", rec.Code, rec.Body)
	}
	cur, _ = f.s.Checkout.Orders.Get(o.ID)
	if cur.Status != orders.StatusCancelled {
		t.Errorf("pedido recusado ficou %s; quero cancelled", cur.Status)
	}
	if want := "nota antiga; substituído por uma nova tentativa do mesmo comprador, o pedido #2"; cur.Notes != want {
		t.Errorf("notas = %q, quero %q", cur.Notes, want)
	}
}
