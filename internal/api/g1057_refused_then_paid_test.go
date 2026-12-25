package api

import (
	"net/http"
	"testing"

	"opdeals/internal/orders"
)

// G1057: o pagamento foi recusado, o pedido ficou "failed" e depois veio um aprovado
// com o estoque sem gravar. O pedido volta a "pending" com a marca de espera, não fica
// recusado com um pagamento aprovado dentro. Só dado fictício.
func TestG1057RefusedThenPaidStockDownWaitsPending(t *testing.T) {
	f := splitFiles(t, checkoutServer(t))
	o := f.createOrder(t)
	f.put(o, 1, "rejected")
	f.notice(t, 1, http.StatusOK)
	if got := f.order(t, o.ID); got.Status != orders.StatusFailed || got.StockPending != nil {
		t.Fatalf("depois da recusa: %s, marca %+v", got.Status, got.StockPending)
	}
	f.put(o, 2, "approved")
	fix := jam(t, folderOf(f.store), 0o500)
	f.notice(t, 2, http.StatusInternalServerError)
	fix()
	got := f.wantWaiting(t, o.ID, 2)
	if got.StockPending.Was != orders.StatusFailed || got.StockPending.Tries != 1 {
		t.Fatalf("marca = %+v", got.StockPending)
	}
	if n := unitsSold(t, f.store); n != 0 {
		t.Fatalf("vendidas antes da baixa = %d", n)
	}
	f.notice(t, 2, http.StatusOK)
	f.wantPaid(t, o.ID, 2)
}
