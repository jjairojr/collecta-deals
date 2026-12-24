package api

import (
	"net/http"
	"strconv"
	"testing"

	"opdeals/internal/orders"
)

// G1055 W8: o aviso do Mercado Pago com o tipo só no endereço (?type=payment) e sem
// corpo paga o pedido. Assinatura com o segredo de teste, gateway falso e pedido
// inventado.
func TestG1055NoticeTypeOnlyInTheQueryPays(t *testing.T) {
	f, gw := pixServer(t, true)
	id := createCardOrder(t, f, pixOrderBody()).ID
	gw.move(testPixID, "approved", "accredited")
	pay := strconv.FormatInt(testPixID, 10)

	rec := f.do(t, http.MethodPost, "/api/orders/mp-webhook?type=payment&data.id="+pay, nil,
		map[string]string{"x-signature": signature(pay, "req-g1055", testWebhookSecret), "x-request-id": "req-g1055"})
	if rec.Code != http.StatusOK {
		t.Fatalf("aviso só no endereço: %d %s", rec.Code, rec.Body)
	}
	if o := f.order(t, id); o.Status != orders.StatusPaid || o.PaidAt.IsZero() || len(f.soldTrades(t)) == 0 {
		t.Fatalf("aviso com o tipo só no endereço foi ignorado: pedido %s", o.Status)
	}
}
