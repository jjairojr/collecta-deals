package api

import (
	"net/http"
	"testing"

	"opdeals/internal/orders"
)

// Nova tentativa recusada (sem estoque) não cancela o pedido anterior do comprador, que
// ninguém substituiu (G478). Antes ele era cancelado e o comprador ficava sem nenhum.
func TestRefusedRetryKeepsPreviousOrder(t *testing.T) {
	f, fc := couponServer(t)
	mustCreate(t, f, otherBuyer(validOrderBody(1, 25000))) // Bruno reserva 1 de 3
	first := mustCreate(t, f, couponBody(2, 25000, "c1"))

	rec := f.do(t, http.MethodPost, "/api/orders", validOrderBody(3, 25000), storefrontHeaders())
	if rec.Code != http.StatusConflict {
		t.Fatalf("nova tentativa: %d %s", rec.Code, rec.Body)
	}
	got, _ := f.s.Checkout.Orders.Get(first.ID)
	if got.Status != orders.StatusPending || got.Notes != "" {
		t.Fatalf("pedido anterior = %s (%q)", got.Status, got.Notes)
	}
	if !got.CouponsReleasedAt.IsZero() || len(fc.releasedCodes()) != 0 {
		t.Fatalf("o cupom do pedido anterior foi solto: %v", fc.releasedCodes())
	}

	// Aceita, a nova tentativa segue trocando a anterior, como antes.
	mustCreate(t, f, validOrderBody(1, 25000))
	got, _ = f.s.Checkout.Orders.Get(first.ID)
	if got.Status != orders.StatusCancelled {
		t.Fatalf("pedido anterior = %s, quer cancelado", got.Status)
	}
}
