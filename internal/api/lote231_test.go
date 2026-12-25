package api

import (
	"net/http"
	"strings"
	"testing"

	"opdeals/internal/orders"
)

// Lote 231, parte A: paymentReceived na página do pedido e em "Meus pedidos", só enquanto o
// pedido pago espera a baixa no estoque.

const receivedField = "paymentReceived"

func (f *checkoutFixture) wantReceived(t *testing.T, step, id string, want bool) {
	t.Helper()
	view, raw := f.public(t, id)
	if view.PaymentReceived != want || strings.Contains(raw, receivedField) != want {
		t.Fatalf("%s: página = %s", step, raw)
	}
	if _, err := f.s.Checkout.Orders.Update(id, func(o *orders.Order) { o.CollectaUserID = "conta-1" }); err != nil {
		t.Fatal(err)
	}
	rec := f.do(t, http.MethodGet, "/api/orders?collectaUserId=conta-1", nil, storefrontHeaders())
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), id) || strings.Contains(rec.Body.String(), receivedField) != want {
		t.Fatalf("%s: meus pedidos = %d %s", step, rec.Code, rec.Body)
	}
}

func TestPaymentReceivedOnPix(t *testing.T) {
	f, gw := pixServer(t, true)
	splitFiles(t, f)
	o := mustCreate(t, f, pixOrderBody())
	f.wantReceived(t, "Pix sem pagar", o.ID, false)
	gw.move(o.MP.Pix.PaymentID, "approved", "accredited")
	fix := jam(t, folderOf(f.store), 0o500)
	f.notice(t, o.MP.Pix.PaymentID, http.StatusInternalServerError)
	f.wantReceived(t, "pago, sem baixa", o.ID, true)
	f.expire(t, o.ID)
	f.wantReceived(t, "pago, sem baixa, prazo vencido", o.ID, true)
	fix()
	f.notice(t, o.MP.Pix.PaymentID, http.StatusOK)
	f.wantPaid(t, o.ID, 2)
	f.wantReceived(t, "baixa gravada", o.ID, false)
}

func TestPaymentReceivedOnCard(t *testing.T) {
	d := newCardDesk(t)
	f := d.f
	splitFiles(t, f)
	d.id = createCardOrder(t, f, cardOrderBody()).ID
	f.wantReceived(t, "cartão sem pagar", d.id, false)
	d.answers("approved", false)
	fix := jam(t, folderOf(f.store), 0o500)
	d.touch(t)
	f.wantReceived(t, "pago, sem baixa", d.id, true)
	fix()
	if err := f.tick(t, d.id); err != nil {
		t.Fatal(err)
	}
	f.wantPaid(t, d.id, 2)
	f.wantReceived(t, "baixa gravada", d.id, false)
}

// Em análise de verdade o dinheiro não entrou: cardOpen e cardReview como hoje, sem o campo.
func TestCardInReviewIsNotPaymentReceived(t *testing.T) {
	for _, status := range []string{"in_process", "pending"} {
		d := newCardDesk(t)
		d.answers(status, false)
		d.touch(t)
		d.f.wantReceived(t, status, d.id, false)
		view, raw := d.f.public(t, d.id)
		if !view.CardOpen || view.CardReview != (status == "in_process") {
			t.Fatalf("%s: página = %s", status, raw)
		}
	}
}

// O dinheiro voltou antes da baixa: o campo some junto.
func TestPaymentReceivedGoesAwayWithRefund(t *testing.T) {
	f := splitFiles(t, checkoutServer(t))
	o := f.createOrder(t)
	f.put(o, 1, "approved")
	fix := jam(t, folderOf(f.store), 0o500)
	f.notice(t, 1, http.StatusInternalServerError)
	f.wantReceived(t, "pago, sem baixa", o.ID, true)
	fix()
	f.put(o, 1, "refunded")
	f.notice(t, 1, http.StatusOK)
	f.wantReceived(t, "estornado", o.ID, false)
}
