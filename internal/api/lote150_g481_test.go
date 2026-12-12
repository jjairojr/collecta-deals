package api

import (
	"net/http"
	"strings"
	"testing"
)

// O cancelamento do pedido no reserveCoupons que não grava vai para o log (G481). Antes o
// erro sumia e ninguém sabia que o pedido ficou pendente segurando o estoque.
func TestCouponCancelFailureIsLogged(t *testing.T) {
	f, fc := couponServer(t)
	f.s.Checkout.Coupons = lockingCoupons{fakeCoupons: fc, lock: readOnlyOrders(t, f)}
	out := captureStdout(t, func() {
		rec := f.do(t, http.MethodPost, "/api/orders", couponBody(2, 25000, "c1"), storefrontHeaders())
		if rec.Code != http.StatusInternalServerError {
			t.Errorf("status %d, corpo %s", rec.Code, rec.Body)
		}
	})
	if !strings.Contains(out, "cancelar pedido #1 (gravação dos cupons falhou") {
		t.Fatalf("log sem a falha do cancelamento:\n%s", out)
	}
}
