package api

import (
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"

	"opdeals/internal/conversations"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/postsale"
	"opdeals/internal/trades"
)

// G920: o cancelado pago depois (G909) passa para Pago no painel só com as 4 travas do
// CEO (21/12). Sem cupom de novo, sem mensagem automática, com quem e quando na nota.

// park faz o pagamento pay chegar pelo aviso no pedido cancelado: fica a nota "pago
// depois de cancelado" e a tentativa aprovada.
func (f *checkoutFixture) park(t *testing.T, pay mercadopago.Payment) orders.Order {
	t.Helper()
	f.approvedFound(pay.ID, pay)
	_ = logOf(t, func() {
		if rec := f.webhook(t, strconv.FormatInt(pay.ID, 10), testWebhookSecret); rec.Code != http.StatusOK {
			t.Errorf("aviso: %d", rec.Code)
		}
	})
	got := f.order(t, pay.ExternalReference)
	if got.Status != orders.StatusCancelled || !parkedMark(got.Notes, pay.ID) {
		t.Fatalf("não ficou em Problemas: %s %q", got.Status, got.Notes)
	}
	return got
}

// toPaid pede ao painel a passagem para Pago.
func (f *checkoutFixture) toPaid(t *testing.T, id string) (int, string, string) {
	t.Helper()
	var code int
	var body string
	log := logOf(t, func() {
		rec := f.do(t, http.MethodPatch, "/api/orders/"+id, map[string]string{"status": "paid"}, adminHeaders)
		code, body = rec.Code, rec.Body.String()
	})
	return code, body, log
}

// refused confere a recusa: 409 com o motivo, e o pedido e o estoque iguais a antes.
func (f *checkoutFixture) refused(t *testing.T, before orders.Order, want string) {
	t.Helper()
	sold := soldUnits(f.soldTrades(t))
	code, body, _ := f.toPaid(t, before.ID)
	if code != http.StatusConflict || !strings.Contains(body, want) {
		t.Fatalf("resposta %d %q, esperava %q", code, body, want)
	}
	got := f.order(t, before.ID)
	got.UpdatedAt, before.UpdatedAt = time.Time{}, time.Time{}
	if withoutPark(t, got) != withoutPark(t, before) || got.Notes != before.Notes || got.Revived != nil {
		t.Fatalf("o pedido mudou na recusa:\n%s\n%s", withoutPark(t, before), withoutPark(t, got))
	}
	if n := soldUnits(f.soldTrades(t)); n != sold {
		t.Fatalf("vendeu na recusa: %d → %d", sold, n)
	}
}

// Passa: nota, valor igual, estoque livre e sem #M. Vira Pago, vende o estoque, o
// pagamento que vale é o pago depois, e a nota diz quem e quando.
func TestReviveParkedOrder(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	f.park(t, cardPayment(8, o.ID, "approved", "accredited", 3))
	start := time.Now()
	code, body, log := f.toPaid(t, o.ID)
	if code != http.StatusOK {
		t.Fatalf("resposta %d %s", code, body)
	}
	got := f.order(t, o.ID)
	if got.Status != orders.StatusPaid || got.PaidAt.Before(start) || got.MP.PaymentID != 8 || got.MP.Status != "approved" || got.MP.Method != "master" || got.MP.Installments != 3 {
		t.Fatalf("pedido %s, pago em %v, mp %+v", got.Status, got.PaidAt, got.MP)
	}
	if r := got.Revived; r == nil || r.By != revivedBy || r.PaymentID != 8 || r.At.Before(start) {
		t.Fatalf("registro = %+v", got.Revived)
	}
	if !strings.Contains(got.Notes, "passado de cancelado para Pago por painel (senha de admin) em ") || !strings.Contains(got.Notes, "com o pagamento nº 8; sem mensagem automática") {
		t.Fatalf("notas = %q", got.Notes)
	}
	if n := soldUnits(f.soldTrades(t)); n != 2 || !got.HoldsStock() {
		t.Fatalf("vendidas %d", n)
	}
	if !strings.Contains(log, "pedido #1: cancelado passado para Pago no painel com o pagamento 8 (G920)") {
		t.Fatalf("log = %s", log)
	}
	// O aviso repetido do pagamento 8 não vira pagamento a mais.
	notes := got.Notes
	_ = logOf(t, func() { _ = f.webhook(t, "8", testWebhookSecret) })
	if again := f.order(t, o.ID); again.Notes != notes || again.Status != orders.StatusPaid {
		t.Fatalf("aviso repetido: %s %q", again.Status, again.Notes)
	}
	// A devolução do 8 no Mercado Pago passa o pedido para Estornado.
	f.approvedFound(8, cardPayment(8, o.ID, "refunded", "refunded", 3))
	_ = logOf(t, func() { _ = f.webhook(t, "8", testWebhookSecret) })
	if back := f.order(t, o.ID); back.Status != orders.StatusRefunded {
		t.Fatalf("devolvido: %s", back.Status)
	}
}

// Trava 1: sem a nota, o cancelado não passa para Pago. As outras saídas do cancelado
// seguem fechadas.
func TestReviveNeedsParkedNote(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	f.refused(t, f.order(t, o.ID), `o pedido não tem a nota "pago depois de cancelado"`)
	// Nota antiga, só "pagamento duplicado 8", com a tentativa aprovada: também não.
	old, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) {
		x.Notes = "pagamento duplicado 8"
		x.MP.RecordAttempt(orders.PaymentAttempt{PaymentID: 8, Status: "approved", AmountBRL: 512}, time.Now())
	})
	if err != nil {
		t.Fatal(err)
	}
	f.refused(t, old, "não tem a nota")
	for _, to := range []string{"shipped", "delivered", "vault", "refunded"} {
		rec := f.do(t, http.MethodPatch, "/api/orders/"+o.ID, map[string]string{"status": to}, adminHeaders)
		if rec.Code != http.StatusConflict {
			t.Fatalf("cancelado → %s: %d", to, rec.Code)
		}
	}
}

// Trava 1: a nota do 80 não vale para o 8.
func TestReviveWholeNumber(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	before, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) {
		x.Notes = "pago depois de cancelado: pagamento duplicado 80, R$ 512,00 em 27/11 11:20; a loja decide entre enviar e estornar"
		x.MP.RecordAttempt(orders.PaymentAttempt{PaymentID: 8, Status: "approved", AmountBRL: 512}, time.Now())
		x.MP.RecordAttempt(orders.PaymentAttempt{PaymentID: 80, Status: "refunded", AmountBRL: 512}, time.Now())
	})
	if err != nil {
		t.Fatal(err)
	}
	f.refused(t, before, "não está mais aprovado")
}

// Trava 1: o pagamento devolvido, outro pagamento aprovado, dois pagos depois, o "Já
// resolvi" e o valor não registrado recusam.
func TestReviveParkedPaymentMustBeTheOnlyApproved(t *testing.T) {
	cases := []struct {
		name string
		edit func(x *orders.Order)
		want string
	}{
		{"devolvido", func(x *orders.Order) {
			x.MP.RecordAttempt(orders.PaymentAttempt{PaymentID: 8, Status: "refunded", AmountBRL: 512}, time.Now())
		}, "não está mais aprovado"},
		{"dois pagos depois", func(x *orders.Order) {
			x.Notes = appendNote(x.Notes, "pago depois de cancelado: pagamento duplicado 9, R$ 512,00 em 27/11 11:30; a loja decide entre enviar e estornar")
			x.MP.RecordAttempt(orders.PaymentAttempt{PaymentID: 9, Status: "approved", AmountBRL: 512}, time.Now())
		}, "mais de um pagamento pago depois de cancelado"},
		{"outro aprovado", func(x *orders.Order) {
			x.MP.RecordAttempt(orders.PaymentAttempt{PaymentID: 9, Status: "approved", AmountBRL: 512}, time.Now())
		}, "outro pagamento aprovado"},
		{"próprio aprovado antes", func(x *orders.Order) { x.MP.Status = "approved" }, "outro pagamento aprovado"},
		{"já resolvido", func(x *orders.Order) { x.Notes = appendNote(x.Notes, "pagamento 8 resolvido") }, "já está marcado como resolvido"},
		{"sem valor", func(x *orders.Order) {
			x.MP.RecordAttempt(orders.PaymentAttempt{PaymentID: 8, Status: "approved"}, time.Now())
		}, "não ficou registrado"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f := checkoutServer(t)
			o := f.cancelledOrder(t, 5*time.Minute)
			f.park(t, cardPayment(8, o.ID, "approved", "accredited", 3))
			before, err := f.s.Checkout.Orders.Update(o.ID, c.edit)
			if err != nil {
				t.Fatal(err)
			}
			f.refused(t, before, c.want)
		})
	}
}

// Trava 2: valor aprovado diferente do total recusa, para mais e para menos.
func TestReviveNeedsSameAmount(t *testing.T) {
	for _, amount := range []float64{511.99, 512.01, 1024} {
		f := checkoutServer(t)
		o := f.cancelledOrder(t, 5*time.Minute)
		pay := cardPayment(8, o.ID, "approved", "accredited", 1)
		pay.AmountBRL = amount
		before := f.park(t, pay)
		f.refused(t, before, "e o pedido é de R$ 512,00: valores diferentes")
	}
}

// Trava 3: a unidade reservada para outro comprador não sai dele.
func TestReviveLeavesOtherReservation(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	before := f.park(t, cardPayment(8, o.ID, "approved", "accredited", 1))
	other := mustCreate(t, f, otherBuyer(validOrderBody(2, 25000)))
	f.refused(t, before, "a unidade está reservada para outro pedido")
	if kept := f.order(t, other.ID); kept.Status != orders.StatusPending || !kept.Reserves(time.Now()) {
		t.Fatalf("outro comprador: %s, reserva %v", kept.Status, kept.Reserves(time.Now()))
	}
}

// Trava 3: falta estoque recusa, sem vender nada.
func TestReviveNeedsStock(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	before := f.park(t, cardPayment(8, o.ID, "approved", "accredited", 1))
	if _, err := f.store.Sell(f.newer.ID, trades.Sale{Qty: 2, SellPrice: 500, SellCurrency: "BRL", SellDate: "2026-12-21", Buyer: "balcão"}); err != nil {
		t.Fatal(err)
	}
	f.refused(t, before, "dê entrada no estoque antes de passar o pedido para Pago")
}

// Trava 4: o #M pendente ou pago recusa com "cancele o #M antes". Cancelado o #M, passa.
// G930: o #M no cofre também recusa (revive.go, replacementBlocks).
func TestReviveWaitsForReplacement(t *testing.T) {
	f := checkoutServer(t)
	a := mustCreate(t, f, validOrderBody(2, 25000))
	b := mustCreate(t, f, validOrderBody(1, 25000))
	if _, err := f.s.Checkout.Orders.Update(a.ID, func(x *orders.Order) { x.ExpiresAt = time.Now().Add(-5 * time.Minute) }); err != nil {
		t.Fatal(err)
	}
	before := f.park(t, cardPayment(9, a.ID, "approved", "accredited", 1))
	if before.SupersededBy != b.Number {
		t.Fatalf("trocado por %d", before.SupersededBy)
	}
	f.refused(t, before, "cancele o #2 antes")
	for _, st := range []orders.Status{orders.StatusPaid, orders.StatusOversold, orders.StatusShipped, orders.StatusDelivered, orders.StatusVault} {
		if _, err := f.s.Checkout.Orders.Update(b.ID, func(x *orders.Order) { x.Status = st }); err != nil {
			t.Fatal(err)
		}
		f.refused(t, before, "cancele o #2 antes")
	}
	if _, err := f.s.Checkout.Orders.Update(b.ID, func(x *orders.Order) { x.Status = orders.StatusCancelled }); err != nil {
		t.Fatal(err)
	}
	if code, body, _ := f.toPaid(t, a.ID); code != http.StatusOK {
		t.Fatalf("com o #2 cancelado: %d %s", code, body)
	}
}

// Trava 4 pelo ReplacedBy, e o #M que sumiu da lista.
func TestReviveReplacedBy(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	f.park(t, cardPayment(8, o.ID, "approved", "accredited", 1))
	m := mustCreate(t, f, otherBuyer(validOrderBody(1, 25000)))
	before, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) { x.ReplacedBy = m.Number })
	if err != nil {
		t.Fatal(err)
	}
	f.refused(t, before, "cancele o #2 antes")
	gone, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) { x.ReplacedBy = 99 })
	if err != nil {
		t.Fatal(err)
	}
	f.refused(t, gone, "não achei o #99")
}

// Cupom: o cancelado já soltou o cupom. A passagem para Pago não reserva nem solta de
// novo, e anota que os cupons foram liberados antes.
func TestReviveDoesNotReuseCoupon(t *testing.T) {
	f, fc := couponServer(t)
	o := f.createCouponOrder(t, "c1")
	if rec := f.do(t, http.MethodPatch, "/api/orders/"+o.ID, map[string]string{"status": "cancelled"}, adminHeaders); rec.Code != http.StatusOK {
		t.Fatalf("cancelar: %d %s", rec.Code, rec.Body)
	}
	cancelled, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) { x.ExpiresAt = time.Now().Add(-5 * time.Minute) })
	if err != nil {
		t.Fatal(err)
	}
	if cancelled.CouponsReleasedAt.IsZero() {
		t.Fatal("o cancelamento não soltou o cupom")
	}
	pay := cardPayment(8, o.ID, "approved", "accredited", 1)
	pay.AmountBRL = cancelled.Totals.TotalBRL
	f.park(t, pay)
	fc.mu.Lock()
	reserves, released := len(fc.reserves), len(fc.released)
	fc.mu.Unlock()
	if code, body, _ := f.toPaid(t, o.ID); code != http.StatusOK {
		t.Fatalf("resposta %d %s", code, body)
	}
	got := f.order(t, o.ID)
	fc.mu.Lock()
	defer fc.mu.Unlock()
	if len(fc.reserves) != reserves || len(fc.released) != released {
		t.Fatalf("cupom: reservas %d→%d, solturas %d→%d", reserves, len(fc.reserves), released, len(fc.released))
	}
	if got.Status != orders.StatusPaid || !got.CouponsReleasedAt.Equal(cancelled.CouponsReleasedAt) || !strings.Contains(got.Notes, "cupons liberados antes do pagamento") {
		t.Fatalf("pedido %s, cupons soltos em %v, notas %q", got.Status, got.CouponsReleasedAt, got.Notes)
	}
}

// Sem mensagem automática: nem oferta, nem código de rastreio, nem pedido de avaliação.
func TestRevivedGetsNoAutomaticMessage(t *testing.T) {
	now := time.Now()
	o := orders.Order{
		ID: "r1", Number: 1, Status: orders.StatusPaid, CreatedAt: now.Add(-2 * time.Hour), PaidAt: now.Add(-time.Hour),
		Buyer: orders.Buyer{Name: "Ana Souza", Phone: "(11) 99999-8888"},
	}
	if !postsale.EligibleForOffer(o, nil, now) {
		t.Fatal("sem a marca, o pedido recebe a oferta: o teste não prova nada")
	}
	o.Revived = &orders.Revived{At: now.Add(-time.Hour), By: revivedBy, PaymentID: 8}
	if postsale.EligibleForOffer(o, nil, now) {
		t.Fatal("oferta para o pedido passado para Pago")
	}

	shipped := o
	shipped.Revived = nil
	shipped.Status, shipped.ShippedAt, shipped.TrackingCode = orders.StatusShipped, now.Add(-time.Hour), "AA123456789BR"
	if len(trackingDue([]orders.Order{shipped}, now)) != 1 {
		t.Fatal("sem a marca, o rastreio sai: o teste não prova nada")
	}
	shipped.Revived = o.Revived
	if len(trackingDue([]orders.Order{shipped}, now)) != 0 {
		t.Fatal("rastreio automático para o pedido passado para Pago")
	}

	pick := shipped
	pick.Revived = nil
	if reason, _ := reviewBlockedBy(pick, []orders.Order{pick}, []conversations.Conversation{}, now); reason != "" {
		t.Fatalf("sem a marca, a avaliação sai: %q", reason)
	}
	if reason, later := reviewBlockedBy(shipped, []orders.Order{shipped}, nil, now); reason != reasonRevived || later {
		t.Fatalf("avaliação: %q, depois %v", reason, later)
	}
}

func TestParkedMarkWholeNumber(t *testing.T) {
	notes := "pago depois de cancelado: pagamento duplicado 80, R$ 1,00 em 01/12 10:00; a loja decide entre enviar e estornar"
	if parkedMark(notes, 8) || !parkedMark(notes, 80) || parkedMark("pagamento duplicado 8", 8) {
		t.Fatal("marca errada")
	}
	if !settledMark("pagamento 8 resolvido", 8) || settledMark("pagamento 80 resolvido", 8) {
		t.Fatal("resolvido errado")
	}
}

// A baixa que já foi gravada no estoque para este pedido (o arquivo de pedidos falhou
// depois) não é vendida de novo nem conta como falta.
func TestReviveAdoptsRecordedSale(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	f.park(t, cardPayment(8, o.ID, "approved", "accredited", 1))
	if _, err := f.store.Sell(f.newer.ID, trades.Sale{Qty: 2, SellPrice: 500, SellCurrency: "BRL", SellDate: "2026-12-21", Buyer: siteBuyer(&o), Channel: trades.ChannelSite}); err != nil {
		t.Fatal(err)
	}
	if code, body, _ := f.toPaid(t, o.ID); code != http.StatusOK {
		t.Fatalf("resposta %d %s", code, body)
	}
	if got := f.order(t, o.ID); got.Status != orders.StatusPaid || len(got.Lines[0].TradeIDs) != 1 || soldUnits(f.soldTrades(t)) != 2 {
		t.Fatalf("pedido %s, baixas %v, vendidas %d", got.Status, got.Lines[0].TradeIDs, soldUnits(f.soldTrades(t)))
	}
}

// Revive só aceita o cancelado, e nunca o pedido do cofre.
func TestReviveOnlyCancelled(t *testing.T) {
	now := time.Now()
	rev := orders.Revived{At: now, By: revivedBy, PaymentID: 8}
	for _, st := range []orders.Status{orders.StatusPending, orders.StatusPaid, orders.StatusRefunded, orders.StatusOversold, orders.StatusFailed} {
		o := orders.Order{Status: st, ExpiresAt: now.Add(time.Hour)}
		if err := orders.Revive(&o, rev); err == nil || o.Status != st || o.Revived != nil {
			t.Fatalf("%s: %v, ficou %s", st, err, o.Status)
		}
	}
	vault := orders.Order{Status: orders.StatusCancelled, Vault: &orders.Vault{}}
	if err := orders.Revive(&vault, rev); err == nil || vault.Status != orders.StatusCancelled {
		t.Fatalf("cofre: %v", err)
	}
	ok := orders.Order{Status: orders.StatusCancelled}
	if err := orders.Revive(&ok, rev); err != nil || ok.Status != orders.StatusPaid || !ok.PaidAt.Equal(now) || ok.Revived == nil {
		t.Fatalf("cancelado: %v %+v", err, ok)
	}
}

// O pedido do cofre não passa para Pago pelo painel, mesmo com as travas certas.
func TestReviveRefusesVaultOrder(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	f.park(t, cardPayment(8, o.ID, "approved", "accredited", 1))
	before, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) { x.Vault = &orders.Vault{} })
	if err != nil {
		t.Fatal(err)
	}
	f.refused(t, before, "pedido do cofre")
}
