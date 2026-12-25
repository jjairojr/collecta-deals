package api

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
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

// Valor diferente: a consulta grava e o aviso chega depois, ou chegam dois avisos. A
// nota fica uma vez, como no cancelado. Outro pagamento com valor diferente ganha a sua.
func TestOtherAmountNotedOnce(t *testing.T) {
	f := checkoutServer(t)
	o := f.refusedOrder(t, 5*time.Minute)
	pay := cardPayment(8, o.ID, "approved", "accredited", 1)
	pay.AmountBRL = o.Totals.TotalBRL - 10
	f.approvedFound(8, pay)
	_ = logOf(t, func() { _ = f.s.paymentCheckTick(t.Context()) })
	_ = logOf(t, func() {
		for range 2 {
			if err := f.s.applyPayment(t.Context(), pay); err != nil {
				t.Fatal(err)
			}
		}
	})
	got := f.order(t, o.ID)
	if got.Status != orders.StatusFailed || got.MP.PaymentID != 8 || strings.Count(got.Notes, "difere do total") != 1 || soldUnits(f.soldTrades(t)) != 0 {
		t.Fatalf("pedido %s, mp %+v, notas %q", got.Status, got.MP, got.Notes)
	}
	other := cardPayment(9, o.ID, "approved", "accredited", 1)
	other.AmountBRL = o.Totals.TotalBRL - 10
	_ = logOf(t, func() {
		if err := f.s.applyPayment(t.Context(), other); err != nil {
			t.Fatal(err)
		}
	})
	if got := f.order(t, o.ID); got.MP.PaymentID != 9 || strings.Count(got.Notes, "difere do total") != 2 {
		t.Fatalf("outro pagamento: mp %+v, notas %q", got.MP, got.Notes)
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

// Caso do QA (ACEITE-438): recusado há 40 min, a consulta passa nos três momentos e só
// acha recusas, uma delas nova. A hora da falha é o UpdatedAt (recovery.go): a consulta
// não pode mexer nela, ou a mensagem de recuperação sai mais tarde e a janela de 18 h
// conta da última consulta. O pedido fica na lista com a mesma hora, como sem consulta.
func TestCheckKeepsRefusedRecoveryTime(t *testing.T) {
	f := checkoutServer(t)
	o := f.refusedOrder(t, 0)
	refusedAt := o.UpdatedAt
	inList := func(now time.Time) bool {
		t.Helper()
		all, err := f.s.Checkout.Orders.List()
		if err != nil {
			t.Fatal(err)
		}
		for _, c := range recoveryCandidates(all, now, false) {
			if c.ID == o.ID {
				return true
			}
		}
		return false
	}
	check := func(step string) {
		t.Helper()
		got := f.order(t, o.ID)
		at, reason, ok := failedAt(got, refusedAt.Add(40*time.Minute))
		if !ok || reason != recoveryReasonFail || !at.Equal(refusedAt) || !got.UpdatedAt.Equal(refusedAt) {
			t.Fatalf("%s: falha em %v (%s, %v), UpdatedAt %v; recusado em %v", step, at, reason, ok, got.UpdatedAt, refusedAt)
		}
		// Mesmo envio e mesma janela de hoje: entra aos 15 min e sai às 18 h da recusa.
		if inList(refusedAt.Add(14*time.Minute)) || !inList(refusedAt.Add(40*time.Minute)) ||
			!inList(refusedAt.Add(18*time.Hour-time.Minute)) || inList(refusedAt.Add(18*time.Hour+time.Minute)) {
			t.Fatalf("%s: janela da recuperação mudou", step)
		}
	}
	check("sem consulta")
	answers := [][]mercadopago.PaymentResult{
		{{ID: 501, Status: "rejected", StatusDetail: "cc_rejected_other_reason", CreatedAt: mpTime}},
		{{ID: 501, Status: "rejected", StatusDetail: "cc_rejected_other_reason", CreatedAt: mpTime},
			{ID: 502, Status: "rejected", StatusDetail: "cc_rejected_high_risk", CreatedAt: mpTime}},
		{{ID: 501, Status: "rejected", StatusDetail: "cc_rejected_other_reason", CreatedAt: mpTime},
			{ID: 502, Status: "rejected", StatusDetail: "cc_rejected_high_risk", CreatedAt: mpTime}},
	}
	for i, after := range paymentCheckAfter {
		// O relógio anda até o momento: o prazo e a consulta anterior recuam juntos, sem
		// mexer no UpdatedAt.
		if _, err := f.s.Checkout.Orders.TransactKeepUpdated(o.ID, func(x *orders.Order) error {
			x.ExpiresAt = time.Now().Add(-after - time.Second)
			if i > 0 {
				x.MP.CheckedAt = x.ExpiresAt.Add(paymentCheckAfter[i-1])
			}
			return nil
		}); err != nil {
			t.Fatal(err)
		}
		if !paymentCheckDue(f.order(t, o.ID), time.Now()) {
			t.Fatalf("consulta %d não devida", i+1)
		}
		calls := f.answer(answers[i]...)
		_ = logOf(t, func() {
			if err := f.s.paymentCheckTick(t.Context()); err != nil {
				t.Error(err)
			}
		})
		got := f.order(t, o.ID)
		if *calls != 1 || got.Status != orders.StatusFailed || got.MP.CheckedAt.IsZero() {
			t.Fatalf("consulta %d: buscas %d, pedido %s, mp %+v", i+1, *calls, got.Status, got.MP)
		}
		check("depois da consulta " + string(rune('1'+i)))
	}
	if _, ok := attemptOf(f.order(t, o.ID), 502); !ok {
		t.Fatal("a recusa nova não foi anotada")
	}
}
