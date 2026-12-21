package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/orders"
)

// G909: o pedido cancelado (no painel, trocado por outro ou abandonado) segue com a
// página do Mercado Pago pagável até vencer. O pagamento aprovado nela não depende só
// do aviso: a consulta grava como o aviso grava, e o pedido aparece no painel.

// cancelledOrder é um pedido cancelado no painel, com a página do Mercado Pago, cujo
// prazo acabou há ago.
func (f *checkoutFixture) cancelledOrder(t *testing.T, ago time.Duration) orders.Order {
	t.Helper()
	o := f.createOrder(t)
	if rec := f.do(t, http.MethodPatch, "/api/orders/"+o.ID, map[string]string{"status": "cancelled"}, adminHeaders); rec.Code != http.StatusOK {
		t.Fatalf("cancelar no painel: %d %s", rec.Code, rec.Body)
	}
	got, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) { x.ExpiresAt = time.Now().Add(-ago) })
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != orders.StatusCancelled || got.MP.PreferenceID == "" {
		t.Fatalf("pedido %s, preferência %q", got.Status, got.MP.PreferenceID)
	}
	return got
}

// panelStatus é a situação do pedido id na lista do painel ("" se não aparece).
func (f *checkoutFixture) panelStatus(t *testing.T, id string) string {
	t.Helper()
	rec := f.do(t, http.MethodGet, "/api/orders", nil, adminHeaders)
	var all []struct {
		ID     string `json:"id"`
		Status string `json:"status"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &all); err != nil {
		t.Fatal(err)
	}
	for _, o := range all {
		if o.ID == id {
			return o.Status
		}
	}
	return ""
}

func TestCheckSettlesCancelledOrder(t *testing.T) {
	run := func(byCheck bool) (orders.Order, string, int) {
		f := checkoutServer(t)
		o := f.cancelledOrder(t, 5*time.Minute)
		if n := soldUnits(f.soldTrades(t)); n != 0 {
			t.Fatalf("cancelado vendeu %d", n)
		}
		calls := f.approvedFound(8, cardPayment(8, o.ID, "approved", "accredited", 3))
		log := logOf(t, func() {
			if byCheck {
				if err := f.s.paymentCheckTick(t.Context()); err != nil {
					t.Error(err)
				}
			} else if rec := f.webhook(t, "8", testWebhookSecret); rec.Code != http.StatusOK {
				t.Errorf("aviso: %d", rec.Code)
			}
		})
		got := f.order(t, o.ID)
		if byCheck {
			if *calls != 1 {
				t.Fatalf("buscas = %d", *calls)
			}
			if st := f.panelStatus(t, o.ID); st != "paid" {
				t.Fatalf("no painel: %q", st)
			}
		}
		return got, log, soldUnits(f.soldTrades(t))
	}
	byCheck, log, sold := run(true)
	if byCheck.Status != orders.StatusPaid || byCheck.PaidAt.IsZero() || byCheck.MP.PaymentID != 8 || sold != 2 {
		t.Fatalf("consulta: %s, pagamento %d, %d unidades", byCheck.Status, byCheck.MP.PaymentID, sold)
	}
	if !strings.Contains(byCheck.Notes, "pagamento 8 aprovado com o pedido já cancelado") {
		t.Fatalf("notas = %q", byCheck.Notes)
	}
	if !strings.Contains(log, "pagamento 8 aprovado, gravado pela consulta: pedido paid") || strings.Contains(log, "conferir no Mercado Pago") {
		t.Fatalf("log = %s", log)
	}
	byNotice, _, soldNotice := run(false)
	if byNotice.Status != byCheck.Status || byNotice.Notes != byCheck.Notes || soldNotice != sold {
		t.Fatalf("diferente do aviso:\n%s %q %d\n%s %q %d", byCheck.Status, byCheck.Notes, sold, byNotice.Status, byNotice.Notes, soldNotice)
	}
}

// As unidades do cancelado já estão reservadas para outro comprador: oversold, como no
// aviso, e o outro comprador segue com elas.
func TestCheckCancelledOversoldMatchesNotice(t *testing.T) {
	run := func(byCheck bool) (orders.Order, string) {
		f := checkoutServer(t)
		late := f.cancelledOrder(t, 5*time.Minute)
		mustCreate(t, f, otherBuyer(validOrderBody(2, 25000)))
		f.approvedFound(700, cardPayment(700, late.ID, "approved", "accredited", 1))
		log := logOf(t, func() {
			if byCheck {
				_ = f.s.paymentCheckTick(t.Context())
			} else {
				f.webhook(t, "700", testWebhookSecret)
			}
		})
		if n := soldUnits(f.soldTrades(t)); n != 0 {
			t.Fatalf("vendeu %d unidades do outro comprador", n)
		}
		if byCheck {
			if st := f.panelStatus(t, late.ID); st != "oversold" {
				t.Fatalf("no painel: %q", st)
			}
		}
		return f.order(t, late.ID), log
	}
	byCheck, log := run(true)
	if byCheck.Status != orders.StatusOversold || byCheck.MP.PaymentID != 700 ||
		!strings.Contains(byCheck.Notes, "pagamento 700 aprovado com o pedido já cancelado") || !strings.Contains(byCheck.Notes, takenNote) {
		t.Fatalf("consulta: %s %q", byCheck.Status, byCheck.Notes)
	}
	byNotice, _ := run(false)
	if byNotice.Status != byCheck.Status || byNotice.Notes != byCheck.Notes || byNotice.MP.PaymentID != byCheck.MP.PaymentID {
		t.Fatalf("diferente do aviso:\n%s %q\n%s %q", byCheck.Status, byCheck.Notes, byNotice.Status, byNotice.Notes)
	}
	if !strings.Contains(log, "pedido oversold, pago sem estoque") {
		t.Fatalf("log = %s", log)
	}
}

// O pedido trocado por outro do mesmo comprador (supersede) entra na consulta. O
// resultado é o do aviso.
func TestCheckSettlesSupersededOrder(t *testing.T) {
	run := func(byCheck bool) (orders.Order, orders.Order, int) {
		f := checkoutServer(t)
		a := mustCreate(t, f, validOrderBody(2, 25000))
		b := mustCreate(t, f, validOrderBody(1, 25000))
		got, err := f.s.Checkout.Orders.Update(a.ID, func(x *orders.Order) { x.ExpiresAt = time.Now().Add(-5 * time.Minute) })
		if err != nil {
			t.Fatal(err)
		}
		if got.Status != orders.StatusCancelled || got.SupersededBy == 0 {
			t.Fatalf("pedido trocado: %s, por %d", got.Status, got.SupersededBy)
		}
		f.approvedFound(9, cardPayment(9, a.ID, "approved", "accredited", 1))
		_ = logOf(t, func() {
			if byCheck {
				_ = f.s.paymentCheckTick(t.Context())
			} else {
				f.webhook(t, "9", testWebhookSecret)
			}
		})
		return f.order(t, a.ID), f.order(t, b.ID), soldUnits(f.soldTrades(t))
	}
	a, b, sold := run(true)
	if a.Status != orders.StatusPaid && a.Status != orders.StatusOversold {
		t.Fatalf("pedido trocado segue %s depois do aprovado", a.Status)
	}
	if !strings.Contains(a.Notes, "pagamento 9 aprovado com o pedido já cancelado") {
		t.Fatalf("notas = %q", a.Notes)
	}
	na, nb, nsold := run(false)
	if na.Status != a.Status || na.Notes != a.Notes || nb.Status != b.Status || nsold != sold {
		t.Fatalf("diferente do aviso:\n%s %q / %s, %d\n%s %q / %s, %d", a.Status, a.Notes, b.Status, sold, na.Status, na.Notes, nb.Status, nsold)
	}
	t.Logf("trocado: %s, novo: %s, vendidas %d", a.Status, b.Status, sold)
}

// O oversold cancelado no painel já tem o aprovado: a consulta não pergunta e não
// vende o estoque de novo.
func TestCheckSkipsCancelledWithKnownPayment(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	if _, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) {
		x.Status = orders.StatusCancelled
		x.ExpiresAt = time.Now().Add(-5 * time.Minute)
		x.MP.PaymentID, x.MP.Status = 8, "approved"
	}); err != nil {
		t.Fatal(err)
	}
	calls := f.approvedFound(8, cardPayment(8, o.ID, "approved", "accredited", 1))
	_ = logOf(t, func() { _ = f.s.paymentCheckTick(t.Context()) })
	if got := f.order(t, o.ID); *calls != 0 || got.Status != orders.StatusCancelled || soldUnits(f.soldTrades(t)) != 0 {
		t.Fatalf("buscas %d, pedido %s, %d unidades", *calls, got.Status, soldUnits(f.soldTrades(t)))
	}
}
