package api

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/orders"
)

// G917: o pedido recusado ("falhou") segue com a página do Mercado Pago pagável até o
// ExpiresAt. O pagamento aprovado feito nela, com outro cartão, dependia só do aviso.
// Mesma regra do cancelado (G909, paymentCheckDue): a consulta conta do ExpiresAt e
// grava o aprovado pelo applyPayment, como o aviso atrasado de um recusado (G667).

// refusedOrder é um pedido recusado na página do Mercado Pago, cujo prazo acabou há ago
// (ago negativo: o link ainda vale).
func (f *checkoutFixture) refusedOrder(t *testing.T, ago time.Duration) orders.Order {
	t.Helper()
	o := f.createOrder(t)
	pageRefusal(t, f, o.ID, 501)
	got, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) { x.ExpiresAt = time.Now().Add(-ago) })
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != orders.StatusFailed || got.MP.PreferenceID == "" || got.MP.HasApproved() {
		t.Fatalf("pedido %s, preferência %q, mp %+v", got.Status, got.MP.PreferenceID, got.MP)
	}
	return got
}

// Recusado e depois pago na página, sem o aviso: a consulta acha e grava o pago, com
// o estoque, uma vez.
func TestCheckSettlesRefusedOrder(t *testing.T) {
	f := checkoutServer(t)
	o := f.refusedOrder(t, 5*time.Minute)
	calls := f.approvedFound(8, cardPayment(8, o.ID, "approved", "accredited", 3))
	log := logOf(t, func() {
		if err := f.s.paymentCheckTick(t.Context()); err != nil {
			t.Error(err)
		}
	})
	got := f.order(t, o.ID)
	if *calls != 1 || got.Status != orders.StatusPaid || got.PaidAt.IsZero() || got.MP.PaymentID != 8 || got.MP.Status != "approved" {
		t.Fatalf("buscas %d, pedido %s, mp %+v", *calls, got.Status, got.MP)
	}
	if n := soldUnits(f.soldTrades(t)); n != 2 {
		t.Fatalf("baixou %d unidades", n)
	}
	refused, ok1 := attemptOf(got, 501)
	paid, ok2 := attemptOf(got, 8)
	if !ok1 || refused.Status != "rejected" || !ok2 || paid.Status != "approved" || len(got.MP.Attempts) != 2 {
		t.Fatalf("tentativas = %+v", got.MP.Attempts)
	}
	if strings.Count(log, "pagamento 8 aprovado, gravado pela consulta: pedido paid") != 1 || strings.Contains(log, "conferir no Mercado Pago") {
		t.Fatalf("log = %s", log)
	}
	for _, secret := range []string{o.ID, o.Buyer.Name, o.Buyer.Email, o.Buyer.CPF} {
		if secret != "" && strings.Contains(log, secret) {
			t.Errorf("log com %q: %s", secret, log)
		}
	}
	// Pago: a consulta não volta a esse pedido.
	_ = logOf(t, func() { _ = f.s.paymentCheckTick(t.Context()) })
	if *calls != 1 {
		t.Fatalf("consultou de novo: %d", *calls)
	}
}

// Enquanto o link vale, a consulta não pergunta: quem resolve é o aviso. O pedido fica
// igual.
func TestCheckSkipsRefusedWhileLinkIsValid(t *testing.T) {
	f := checkoutServer(t)
	o := f.refusedOrder(t, -10*time.Minute)
	calls := f.approvedFound(8, cardPayment(8, o.ID, "approved", "accredited", 3))
	_ = logOf(t, func() { _ = f.s.paymentCheckTick(t.Context()) })
	got := f.order(t, o.ID)
	if *calls != 0 || got.Status != orders.StatusFailed || !got.MP.CheckedAt.IsZero() || len(got.MP.Attempts) != len(o.MP.Attempts) {
		t.Fatalf("buscas %d, pedido %s, mp %+v", *calls, got.Status, got.MP)
	}
}

// A consulta dá o mesmo resultado do aviso: com as unidades reservadas para outro
// comprador, o recusado pago fica oversold com a nota, e o outro segue com a reserva.
func TestCheckRefusedMatchesNotice(t *testing.T) {
	run := func(byNotice bool) (orders.Order, orders.Order, int) {
		f := checkoutServer(t)
		late := f.refusedOrder(t, 5*time.Minute)
		other := mustCreate(t, f, otherBuyer(validOrderBody(2, 25000)))
		f.approvedFound(700, cardPayment(700, late.ID, "approved", "accredited", 1))
		_ = logOf(t, func() {
			if byNotice {
				if rec := f.webhook(t, "700", testWebhookSecret); rec.Code != http.StatusOK {
					t.Errorf("aviso: %d", rec.Code)
				}
				return
			}
			if err := f.s.paymentCheckTick(t.Context()); err != nil {
				t.Error(err)
			}
		})
		return f.order(t, late.ID), f.order(t, other.ID), soldUnits(f.soldTrades(t))
	}
	got, kept, sold := run(false)
	if got.Status != orders.StatusOversold || got.MP.PaymentID != 700 ||
		strings.Count(got.Notes, "pagamento 700 aprovado com o pedido já recusado") != 1 || strings.Count(got.Notes, takenNote) != 1 {
		t.Fatalf("recusado pago pela consulta: %s %q", got.Status, got.Notes)
	}
	if kept.Status != orders.StatusPending || !kept.Reserves(time.Now()) || sold != 0 {
		t.Fatalf("outro comprador: %s, reserva %v, vendidas %d", kept.Status, kept.Reserves(time.Now()), sold)
	}
	want, _, wantSold := run(true)
	if got.Status != want.Status || got.Notes != want.Notes || got.MP.PaymentID != want.MP.PaymentID || sold != wantSold {
		t.Fatalf("consulta: %s %q; aviso: %s %q", got.Status, got.Notes, want.Status, want.Notes)
	}
}

// Pago com valor diferente do total: fica recusado com a nota, uma vez. Já tem aprovado
// registrado, então a consulta não volta a ele nos outros momentos.
func TestCheckRefusedOtherAmountOnce(t *testing.T) {
	f := checkoutServer(t)
	o := f.refusedOrder(t, 5*time.Minute)
	pay := cardPayment(8, o.ID, "approved", "accredited", 1)
	pay.AmountBRL = o.Totals.TotalBRL - 10
	calls := f.approvedFound(8, pay)
	_ = logOf(t, func() { _ = f.s.paymentCheckTick(t.Context()) })
	got := f.order(t, o.ID)
	if *calls != 1 || got.Status != orders.StatusFailed || strings.Count(got.Notes, "difere do total") != 1 || soldUnits(f.soldTrades(t)) != 0 {
		t.Fatalf("buscas %d, pedido %s %q", *calls, got.Status, got.Notes)
	}
	for _, after := range paymentCheckAfter {
		if now := got.ExpiresAt.Add(after + time.Minute); paymentCheckDue(got, now) {
			t.Fatalf("voltaria a consultar em %v", after)
		}
	}
}

// O cartão recusado no site também deixa a página do Mercado Pago: entra na consulta.
func TestCheckSettlesSiteCardRefusal(t *testing.T) {
	d := newCardDesk(t)
	d.refuse(t)
	if _, err := d.f.s.Checkout.Orders.Update(d.id, func(x *orders.Order) { x.ExpiresAt = time.Now().Add(-5 * time.Minute) }); err != nil {
		t.Fatal(err)
	}
	o := d.order(t)
	if o.MP.PreferenceID == "" {
		t.Skip("pedido de cartão no site sem preferência: não tem página do Mercado Pago")
	}
	pay := cardPayment(8, o.ID, "approved", "accredited", 1)
	pay.AmountBRL = o.Totals.TotalBRL
	calls := d.f.approvedFound(8, pay)
	_ = logOf(t, func() { _ = d.f.s.paymentCheckTick(t.Context()) })
	got := d.order(t)
	if *calls != 1 || got.Status != orders.StatusPaid || got.MP.PaymentID != 8 {
		t.Fatalf("buscas %d, pedido %s, mp %+v", *calls, got.Status, got.MP)
	}
}
