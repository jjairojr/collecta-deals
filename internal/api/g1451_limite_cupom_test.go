package api

import (
	"net/http"
	"testing"

	"opdeals/internal/orders"
)

// G1451: o pedido pendente com ANONOVO10 conta como uso (mutante M13 do aceite da G1440).
// O cartão em análise segue pendente e não é trocado pelo pedido novo; o mesmo CPF não
// usa o código de novo, nem na conferência, nem no pedido.
func TestG1451PendingCardReviewCountsAsUse(t *testing.T) {
	f := checkoutServer(t)
	addAnonovo10(t, f)
	first := f.createPromoOrder(t, guestPromoBody("ANONOVO10", g1440CPF, "ana@example.com"))
	if _, err := f.s.Checkout.Orders.Update(first.ID, func(o *orders.Order) { o.MP.Status = "in_process" }); err != nil {
		t.Fatal(err)
	}

	code, body := f.g1440Check(t, map[string]string{"code": "ANONOVO10", "cpf": g1440CPF})
	wantUsedByBuyer(t, "check com cartão em análise", code, body)
	rec := f.do(t, http.MethodPost, "/api/orders", guestPromoBody("ANONOVO10", g1440CPF, "outra@example.com"), storefrontHeaders())
	wantUsedByBuyer(t, "pedido com cartão em análise", rec.Code, rec.Body.String())

	got, _ := f.s.Checkout.Orders.Get(first.ID)
	if got.Status != orders.StatusPending {
		t.Fatalf("o cartão em análise segue pendente: %s", got.Status)
	}
	// Outra pessoa segue podendo usar.
	f.createPromoOrder(t, guestPromoBody("ANONOVO10", g1440OtherCPF, "bia@example.com"))
}
