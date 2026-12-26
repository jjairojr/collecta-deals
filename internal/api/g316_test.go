package api

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"opdeals/internal/orders"
	"opdeals/internal/promos"
)

// G316: "Vendido com cupom" não soma pedido reembolsado. Usos, desconto, limite
// de usos e primeira compra seguem contando o reembolsado, como antes.
func TestPromoRevenueSkipsRefunded(t *testing.T) {
	f := checkoutServer(t)
	f.addPromo(t, promos.Promo{Code: "PRIMEIRA", Kind: promos.KindPercent, PercentBps: 1000, Active: true, FirstOrderOnly: true, MaxUses: 2})

	paid := f.createPromoOrder(t, promoBody(1, 25000, "PRIMEIRA"))
	f.markPaid(t, paid.ID)
	other := promoBody(1, 25000, "PRIMEIRA")
	other["collectaUserId"] = "u2"
	other["buyer"] = map[string]string{"name": "Outra Pessoa", "email": "outra@x.com", "phone": "11999998888", "cpf": "11144477735"}
	refunded := f.createPromoOrder(t, other)
	if _, err := f.s.Checkout.Orders.Update(refunded.ID, func(o *orders.Order) { o.Status = orders.StatusRefunded }); err != nil {
		t.Fatal(err)
	}

	rec := f.do(t, http.MethodGet, "/api/promos", nil, adminHeaders)
	var out struct {
		Promos []promoView `json:"promos"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	var v promoView
	for _, p := range out.Promos {
		if p.Code == "PRIMEIRA" {
			v = p
		}
	}
	if v.Code == "" {
		t.Fatalf("list = %+v", out.Promos)
	}
	if v.RevenueBRL != paid.Totals.TotalBRL {
		t.Fatalf("vendido com cupom = %v, quer só o pago %v (reembolsado %v)", v.RevenueBRL, paid.Totals.TotalBRL, refunded.Totals.TotalBRL)
	}
	if v.Uses != 2 || v.DiscountBRL != round2(paid.Promo.ValueBRL+refunded.Promo.ValueBRL) {
		t.Fatalf("usos e desconto mudaram: %+v", v)
	}

	// Primeira compra: quem só tem pedido reembolsado já comprou, como antes.
	f.addPromo(t, promos.Promo{Code: "BOASVINDAS", Kind: promos.KindPercent, PercentBps: 500, Active: true, FirstOrderOnly: true})
	again := promoBody(1, 25000, "BOASVINDAS")
	again["collectaUserId"] = "u2"
	again["buyer"] = other["buyer"]
	f.rejectPromo(t, again, promoNotFirst)
	ords, err := f.s.Checkout.Orders.List()
	if err != nil {
		t.Fatal(err)
	}
	if !hasPurchase(ords, "u2", "", time.Now()) {
		t.Fatal("pedido reembolsado deixou de contar como primeira compra")
	}
	// Limite de usos: os 2 usos (pago e reembolsado) esgotam o cupom, como antes.
	third := promoBody(1, 25000, "PRIMEIRA")
	third["collectaUserId"] = "u3"
	third["buyer"] = map[string]string{"name": "Terceira Pessoa", "email": "terceira@x.com", "phone": "11999997777", "cpf": "12345678909"}
	f.rejectPromo(t, third, promoExhausted)
}
