package api

import (
	"context"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"opdeals/internal/collecta"
	"opdeals/internal/orders"
)

// readOnlyOrders troca o arquivo de pedidos por um numa pasta que dá para travar
// (sem gravação), como um disco cheio ou sem permissão.
func readOnlyOrders(t *testing.T, f *checkoutFixture) (lock func()) {
	t.Helper()
	dir := t.TempDir()
	f.s.Checkout.Orders = orders.NewStore(filepath.Join(dir, "orders.json"), f.s.Checkout.Log)
	t.Cleanup(func() { os.Chmod(dir, 0o755) })
	return func() {
		if err := os.Chmod(dir, 0o555); err != nil {
			t.Fatal(err)
		}
	}
}

// Falha ao gravar o pedido novo é erro do servidor: 500 erro_interno, sem o texto do
// sistema na resposta (G480). Antes saía 400 com "permission denied".
func TestOrderCreateStoreWriteErrorIsInternal(t *testing.T) {
	f := checkoutServer(t)
	readOnlyOrders(t, f)()
	rec := f.do(t, http.MethodPost, "/api/orders", validOrderBody(2, 25000), storefrontHeaders())
	wantOrderError(t, rec, http.StatusInternalServerError, "erro_interno", "permission denied")
}

// Pedido mal formado segue 400 com o motivo, como antes.
func TestOrderCreateInvalidLineStaysBadRequest(t *testing.T) {
	f := checkoutServer(t)
	body := validOrderBody(2, 25000)
	lines := body["lines"].([]map[string]interface{})
	body["lines"] = append(lines, lines[0])
	rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status %d, corpo %s", rec.Code, rec.Body.String())
	}
}

// lockingCoupons reserva os cupons e trava a pasta dos pedidos logo depois, para a
// gravação dos cupons no pedido falhar.
type lockingCoupons struct {
	*fakeCoupons
	lock func()
}

func (c lockingCoupons) Reserve(ctx context.Context, userID string, ids []string, totalCents int64) ([]collecta.Coupon, error) {
	out, err := c.fakeCoupons.Reserve(ctx, userID, ids, totalCents)
	c.lock()
	return out, err
}

// Falha ao gravar os cupons no pedido: 500 erro_interno, sem o texto do sistema (G480).
func TestOrderCreateCouponWriteErrorIsInternal(t *testing.T) {
	f, fc := couponServer(t)
	f.s.Checkout.Coupons = lockingCoupons{fakeCoupons: fc, lock: readOnlyOrders(t, f)}
	rec := f.do(t, http.MethodPost, "/api/orders", couponBody(2, 25000, "c1"), storefrontHeaders())
	wantOrderError(t, rec, http.StatusInternalServerError, "erro_interno", "permission denied")
	if got := fc.releasedCodes(); len(got) != 1 {
		t.Fatalf("cupons soltos = %v", got)
	}
}
