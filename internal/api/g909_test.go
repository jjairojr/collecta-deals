package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// G909: o pedido cancelado (no painel, trocado por outro ou abandonado) segue com a
// página do Mercado Pago pagável até vencer. O pagamento aprovado nela não depende só
// do aviso: a consulta acha. Regra do CEO (21/12): o cancelado pago, pelo aviso ou pela
// consulta, só registra o pagamento e vai para Problemas com a nota "pago depois de
// cancelado". Não vira pago, não reserva nem vende estoque, não usa cupom e não manda
// mensagem. Quem chega primeiro dá o resultado; o segundo não repete nada.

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

// parkedNote8 é a nota do cardPayment(8, ...): R$ 512,00, 27/11 14:20 UTC.
const parkedNote8 = "pago depois de cancelado: pagamento duplicado 8, R$ 512,00 em 27/11 11:20; a loja decide entre enviar e estornar"

// panelOrder é o pedido id como o painel recebe (situação, notas e tentativas).
func (f *checkoutFixture) panelOrder(t *testing.T, id string) map[string]any {
	t.Helper()
	rec := f.do(t, http.MethodGet, "/api/orders", nil, adminHeaders)
	var all []map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &all); err != nil {
		t.Fatal(err)
	}
	for _, o := range all {
		if o["id"] == id {
			return o
		}
	}
	t.Fatalf("pedido %s fora do painel", id)
	return nil
}

// withoutPark é o pedido sem o que a consulta pode mudar no cancelado: tentativas,
// notas, hora da consulta e da gravação. O resto tem de ficar igual.
func withoutPark(t *testing.T, o orders.Order) string {
	t.Helper()
	o.MP.Attempts, o.MP.CheckedAt, o.Notes, o.UpdatedAt = nil, time.Time{}, "", time.Time{}
	b, err := json.Marshal(o)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func attemptOf(o orders.Order, id int64) (orders.PaymentAttempt, bool) {
	for _, a := range o.MP.Attempts {
		if a.PaymentID == id {
			return a, true
		}
	}
	return orders.PaymentAttempt{}, false
}

// parkLine é a linha do log do cancelado pago, a mesma pelo aviso e pela consulta.
const parkLine = "pagamento 8 aprovado com o pedido cancelado: registrado, sem estoque nem cupom, ver Problemas no painel"

// assertParked confere o cancelado pago com o cardPayment(8, ...): segue cancelado,
// com o pagamento registrado uma vez e a nota uma vez, sem estoque, e o resto igual a
// before. Vale para o aviso e para a consulta, em qualquer ordem.
func (f *checkoutFixture) assertParked(t *testing.T, before orders.Order) orders.Order {
	t.Helper()
	got := f.order(t, before.ID)
	// Não vira pago.
	if got.Status != orders.StatusCancelled || !got.PaidAt.IsZero() || got.MP.PaymentID != 0 || got.MP.Status != before.MP.Status {
		t.Fatalf("pedido %s, pago em %v, pagamento %d %q", got.Status, got.PaidAt, got.MP.PaymentID, got.MP.Status)
	}
	// Registra o pagamento: número, valor e data.
	a, ok := attemptOf(got, 8)
	if !ok || a.Status != "approved" || a.AmountBRL != 512 || !a.CreatedAt.Equal(cardPayment(8, "", "", "", 0).CreatedAt) || a.OrderStatus != orders.StatusCancelled {
		t.Fatalf("tentativa = %+v", a)
	}
	// A nota, uma vez.
	if got.Notes != appendNote(before.Notes, parkedNote8) {
		t.Fatalf("notas = %q", got.Notes)
	}
	// Não vende nem reserva estoque.
	if n := soldUnits(f.soldTrades(t)); n != 0 || got.Reserves(time.Now()) {
		t.Fatalf("vendeu %d, reserva %v", n, got.Reserves(time.Now()))
	}
	if len(got.MP.Attempts) != len(before.MP.Attempts)+1 {
		t.Fatalf("tentativas = %+v", got.MP.Attempts)
	}
	// Nada mais muda: cupom, mensagem, envio, pagamento.
	if withoutPark(t, got) != withoutPark(t, before) {
		t.Fatalf("mudou além do registro:\n%s\n%s", withoutPark(t, before), withoutPark(t, got))
	}
	return got
}

// Cancelado no painel e pago, achado pela consulta: registra número, valor e data, nota
// "pago depois de cancelado", segue cancelado, sem estoque, e aparece em Problemas.
func TestCheckParksCancelledOrder(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	before := f.order(t, o.ID)
	calls := f.approvedFound(8, cardPayment(8, o.ID, "approved", "accredited", 3))
	log := logOf(t, func() {
		if err := f.s.paymentCheckTick(t.Context()); err != nil {
			t.Error(err)
		}
	})
	if *calls != 1 {
		t.Fatalf("buscas = %d", *calls)
	}
	f.assertParked(t, before)
	// No painel: cancelado, com a marca e a tentativa que põem o pedido em Problemas.
	p := f.panelOrder(t, o.ID)
	notes, _ := p["notes"].(string)
	mp, _ := p["mp"].(map[string]any)
	attempts, _ := mp["attempts"].([]any)
	if p["status"] != "cancelled" || !strings.Contains(notes, "pagamento duplicado 8") || len(attempts) != 1 {
		t.Fatalf("painel: %v %q %v", p["status"], notes, attempts)
	}
	if first, _ := attempts[0].(map[string]any); first["status"] != "approved" || first["amountBRL"] != 512.0 {
		t.Fatalf("tentativa no painel = %v", first)
	}
	if strings.Count(log, parkLine) != 1 || strings.Contains(log, "gravado pela consulta") || strings.Contains(log, "conferir no Mercado Pago") {
		t.Fatalf("log = %s", log)
	}
	// A consulta não volta a esse pedido.
	_ = logOf(t, func() { _ = f.s.paymentCheckTick(t.Context()) })
	if *calls != 1 {
		t.Fatalf("consultou de novo: %d", *calls)
	}
}

// As unidades do cancelado estão reservadas para outro comprador: o cancelado pago
// segue cancelado, e o outro comprador segue com a reserva.
func TestCheckParkLeavesOtherBuyerReservation(t *testing.T) {
	f := checkoutServer(t)
	late := f.cancelledOrder(t, 5*time.Minute)
	other := mustCreate(t, f, otherBuyer(validOrderBody(2, 25000)))
	f.approvedFound(700, cardPayment(700, late.ID, "approved", "accredited", 1))
	_ = logOf(t, func() { _ = f.s.paymentCheckTick(t.Context()) })
	got, kept := f.order(t, late.ID), f.order(t, other.ID)
	if got.Status != orders.StatusCancelled || strings.Contains(got.Notes, takenNote) || !strings.Contains(got.Notes, "pago depois de cancelado: pagamento duplicado 700") {
		t.Fatalf("cancelado: %s %q", got.Status, got.Notes)
	}
	if kept.Status != orders.StatusPending || !kept.Reserves(time.Now()) || soldUnits(f.soldTrades(t)) != 0 {
		t.Fatalf("outro comprador: %s, reserva %v, vendidas %d", kept.Status, kept.Reserves(time.Now()), soldUnits(f.soldTrades(t)))
	}
}

// O pedido trocado por outro do mesmo comprador (o caso do CEO): o comprador já tem o
// pedido novo. O trocado pago fica cancelado em Problemas, e o novo segue com a reserva.
func TestCheckParksSupersededOrder(t *testing.T) {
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
	_ = logOf(t, func() { _ = f.s.paymentCheckTick(t.Context()) })
	old, cur := f.order(t, a.ID), f.order(t, b.ID)
	if old.Status != orders.StatusCancelled || !old.PaidAt.IsZero() || !strings.Contains(old.Notes, "pago depois de cancelado: pagamento duplicado 9") {
		t.Fatalf("trocado: %s %q", old.Status, old.Notes)
	}
	if cur.Status != orders.StatusPending || !cur.Reserves(time.Now()) || soldUnits(f.soldTrades(t)) != 0 {
		t.Fatalf("novo: %s, reserva %v, vendidas %d", cur.Status, cur.Reserves(time.Now()), soldUnits(f.soldTrades(t)))
	}
}

// Cupom: o cancelado já soltou os cupons. O pagamento achado não reserva de novo, não
// marca como usado e não escreve "cupons liberados antes do pagamento".
func TestCheckParkLeavesCouponsAlone(t *testing.T) {
	f, fc := couponServer(t)
	o := f.createCouponOrder(t, "c1")
	if rec := f.do(t, http.MethodPatch, "/api/orders/"+o.ID, map[string]string{"status": "cancelled"}, adminHeaders); rec.Code != http.StatusOK {
		t.Fatalf("cancelar: %d %s", rec.Code, rec.Body)
	}
	before, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) { x.ExpiresAt = time.Now().Add(-5 * time.Minute) })
	if err != nil {
		t.Fatal(err)
	}
	fc.mu.Lock()
	reserves, released := len(fc.reserves), len(fc.released)
	fc.mu.Unlock()
	pay := cardPayment(8, o.ID, "approved", "accredited", 1)
	pay.AmountBRL = before.Totals.TotalBRL
	f.approvedFound(8, pay)
	_ = logOf(t, func() { _ = f.s.paymentCheckTick(t.Context()) })
	got := f.order(t, o.ID)
	fc.mu.Lock()
	defer fc.mu.Unlock()
	if len(fc.reserves) != reserves || len(fc.released) != released {
		t.Fatalf("cupom: reservas %d→%d, solturas %d→%d", reserves, len(fc.reserves), released, len(fc.released))
	}
	if got.Status != orders.StatusCancelled || !got.CouponsReleasedAt.Equal(before.CouponsReleasedAt) || strings.Contains(got.Notes, "cupons liberados") {
		t.Fatalf("pedido %s, cupons soltos em %v (antes %v), notas %q", got.Status, got.CouponsReleasedAt, before.CouponsReleasedAt, got.Notes)
	}
}

// Ordem de chegada 1, consulta → aviso: a consulta acha e registra; o aviso que chega
// depois (atrasado ou reenviado) dá o mesmo pedido e não repete nada.
func TestCancelledPaidCheckThenNotice(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	before := f.order(t, o.ID)
	f.approvedFound(8, cardPayment(8, o.ID, "approved", "accredited", 3))
	var afterCheck orders.Order
	log := logOf(t, func() {
		if err := f.s.paymentCheckTick(t.Context()); err != nil {
			t.Error(err)
		}
		afterCheck = f.order(t, o.ID)
		if rec := f.webhook(t, "8", testWebhookSecret); rec.Code != http.StatusOK {
			t.Errorf("aviso: %d", rec.Code)
		}
	})
	got := f.assertParked(t, before)
	if withoutPark(t, got) != withoutPark(t, afterCheck) || got.Notes != afterCheck.Notes || len(got.MP.Attempts) != len(afterCheck.MP.Attempts) {
		t.Fatalf("o aviso mudou o pedido: %q %+v", got.Notes, got.MP.Attempts)
	}
	if strings.Count(log, parkLine) != 1 {
		t.Fatalf("log = %s", log)
	}
}

// Ordem de chegada 2, aviso → consulta: o aviso registra e põe em Problemas, igual à
// consulta; a consulta depois não pergunta e não repete nada.
func TestCancelledPaidNoticeThenCheck(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	before := f.order(t, o.ID)
	calls := f.approvedFound(8, cardPayment(8, o.ID, "approved", "accredited", 3))
	log := logOf(t, func() {
		if rec := f.webhook(t, "8", testWebhookSecret); rec.Code != http.StatusOK {
			t.Errorf("aviso: %d", rec.Code)
		}
		if err := f.s.paymentCheckTick(t.Context()); err != nil {
			t.Error(err)
		}
	})
	f.assertParked(t, before)
	if *calls != 0 || strings.Count(log, parkLine) != 1 {
		t.Fatalf("buscas %d, log = %s", *calls, log)
	}
	// O mesmo resultado da ordem contrária: só a hora da gravação muda.
	g := checkoutServer(t)
	o2 := g.cancelledOrder(t, 5*time.Minute)
	g.approvedFound(8, cardPayment(8, o2.ID, "approved", "accredited", 3))
	_ = logOf(t, func() { _ = g.s.paymentCheckTick(t.Context()) })
	a, b := f.order(t, o.ID), g.order(t, o2.ID)
	if a.Status != b.Status || strings.TrimPrefix(a.Notes, before.Notes) != strings.TrimPrefix(b.Notes, o2.Notes) || a.MP.PaymentID != b.MP.PaymentID || a.PaidAt != b.PaidAt {
		t.Fatalf("aviso primeiro: %s %q; consulta primeiro: %s %q", a.Status, a.Notes, b.Status, b.Notes)
	}
}

// O trocado pela #412, pago pelo aviso: fica cancelado em Problemas, e o pedido novo do
// mesmo comprador segue com a reserva, como pela consulta.
func TestNoticeParksSupersededOrder(t *testing.T) {
	f := checkoutServer(t)
	a := mustCreate(t, f, validOrderBody(2, 25000))
	b := mustCreate(t, f, validOrderBody(1, 25000))
	old := f.order(t, a.ID)
	if old.Status != orders.StatusCancelled || old.SupersededBy == 0 {
		t.Fatalf("pedido trocado: %s, por %d", old.Status, old.SupersededBy)
	}
	f.approvedFound(9, cardPayment(9, a.ID, "approved", "accredited", 1))
	log := logOf(t, func() {
		if rec := f.webhook(t, "9", testWebhookSecret); rec.Code != http.StatusOK {
			t.Errorf("aviso: %d", rec.Code)
		}
	})
	got, cur := f.order(t, a.ID), f.order(t, b.ID)
	if got.Status != orders.StatusCancelled || !got.PaidAt.IsZero() || got.MP.PaymentID != 0 ||
		strings.Count(got.Notes, "pago depois de cancelado: pagamento duplicado 9") != 1 {
		t.Fatalf("trocado: %s, pagamento %d, %q", got.Status, got.MP.PaymentID, got.Notes)
	}
	if withoutPark(t, got) != withoutPark(t, old) {
		t.Fatalf("trocado mudou além do registro")
	}
	if cur.Status != orders.StatusPending || !cur.Reserves(time.Now()) || soldUnits(f.soldTrades(t)) != 0 {
		t.Fatalf("novo: %s, reserva %v, vendidas %d", cur.Status, cur.Reserves(time.Now()), soldUnits(f.soldTrades(t)))
	}
	if !strings.Contains(log, "pagamento 9 aprovado com o pedido cancelado: registrado") {
		t.Fatalf("log = %s", log)
	}
}

// O aviso repetido do mesmo pagamento não repete a nota, a tentativa nem a linha.
func TestNoticeRepeatedParksOnce(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	before := f.order(t, o.ID)
	f.approvedFound(8, cardPayment(8, o.ID, "approved", "accredited", 3))
	log := logOf(t, func() {
		for range 3 {
			if rec := f.webhook(t, "8", testWebhookSecret); rec.Code != http.StatusOK {
				t.Errorf("aviso: %d", rec.Code)
			}
		}
	})
	f.assertParked(t, before)
	if strings.Count(log, parkLine) != 1 {
		t.Fatalf("log = %s", log)
	}
}

// Devolvido no Mercado Pago depois: a tentativa vira refunded (e sai do aviso do painel),
// o pedido segue cancelado e a nota fica.
func TestNoticeRefundAfterPark(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	f.approvedFound(8, cardPayment(8, o.ID, "approved", "accredited", 3))
	_ = logOf(t, func() { _ = f.webhook(t, "8", testWebhookSecret) })
	f.approvedFound(8, cardPayment(8, o.ID, "refunded", "refunded", 3))
	_ = logOf(t, func() { _ = f.webhook(t, "8", testWebhookSecret) })
	got := f.order(t, o.ID)
	a, ok := attemptOf(got, 8)
	if !ok || a.Status != "refunded" || got.Status != orders.StatusCancelled || strings.Count(got.Notes, "pagamento duplicado 8") != 1 {
		t.Fatalf("pedido %s, tentativa %+v, notas %q", got.Status, a, got.Notes)
	}
}

// Só o aprovado vai para Problemas: o aviso de um pagamento ainda em análise ou pendente
// no cancelado só registra a tentativa, sem nota. Quando ele aprova, aí sim.
func TestNoticeNotApprovedOnCancelledDoesNotPark(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	before := f.order(t, o.ID)
	for _, st := range []string{"in_process", "pending", "authorized"} {
		f.approvedFound(8, cardPayment(8, o.ID, st, "pending_review_manual", 3))
		log := logOf(t, func() { _ = f.webhook(t, "8", testWebhookSecret) })
		got := f.order(t, o.ID)
		if a, ok := attemptOf(got, 8); !ok || a.Status != st || got.Notes != before.Notes || got.Status != orders.StatusCancelled || strings.Contains(log, parkLine) {
			t.Fatalf("%s: pedido %s, tentativa %+v, notas %q", st, got.Status, a, got.Notes)
		}
	}
	f.approvedFound(8, cardPayment(8, o.ID, "approved", "accredited", 3))
	_ = logOf(t, func() { _ = f.webhook(t, "8", testWebhookSecret) })
	if got := f.order(t, o.ID); got.Notes != appendNote(before.Notes, parkedNote8) {
		t.Fatalf("aprovado depois: notas %q", got.Notes)
	}
}

// O oversold cancelado no painel, com o pagamento dele: o aviso repetido desse mesmo
// pagamento não vende o estoque nem ganha a nota de pago depois de cancelado.
func TestNoticeOnCancelledWithOwnPaymentChangesNothing(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	before, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) {
		x.Status = orders.StatusCancelled
		x.ExpiresAt = time.Now().Add(-5 * time.Minute)
		x.MP.PaymentID, x.MP.Status = 8, "approved"
	})
	if err != nil {
		t.Fatal(err)
	}
	f.approvedFound(8, cardPayment(8, o.ID, "approved", "accredited", 1))
	_ = logOf(t, func() { _ = f.webhook(t, "8", testWebhookSecret) })
	got := f.order(t, o.ID)
	if got.Status != orders.StatusCancelled || got.Notes != before.Notes || soldUnits(f.soldTrades(t)) != 0 || withoutPark(t, got) != withoutPark(t, before) {
		t.Fatalf("pedido %s, notas %q, vendidas %d", got.Status, got.Notes, soldUnits(f.soldTrades(t)))
	}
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

// O Pix do próprio pedido trocado, pago depois (nasce com MP.PaymentID e status pendente):
// vai para Problemas como os outros, nas duas ordens de chegada, com o mesmo resultado.
func TestCancelledOwnPixParkedInBothOrders(t *testing.T) {
	run := func(t *testing.T, noticeFirst bool) (orders.Order, string) {
		f, gw := cancelServer(t)
		a := mustCreate(t, f, pixLines(2))
		mustCreate(t, f, pixLines(1)) // a fica cancelado, trocado pelo novo
		f.s.pixCancels.Wait()
		before, err := f.s.Checkout.Orders.Update(a.ID, func(x *orders.Order) { x.ExpiresAt = time.Now().Add(-5 * time.Minute) })
		if err != nil {
			t.Fatal(err)
		}
		pix := before.MP.Pix.PaymentID
		if before.Status != orders.StatusCancelled || before.MP.PaymentID != pix || before.MP.Status == "approved" {
			t.Fatalf("antes: %s, pagamento %d %q, Pix %d", before.Status, before.MP.PaymentID, before.MP.Status, pix)
		}
		gw.move(pix, "approved", "accredited")
		calls := f.answer(mercadopago.PaymentResult{ID: pix, Status: "approved", StatusDetail: "accredited", CreatedAt: mpTime})
		notice := func() {
			if rec := f.webhook(t, strconv.FormatInt(pix, 10), testWebhookSecret); rec.Code != http.StatusOK {
				t.Errorf("aviso: %d", rec.Code)
			}
		}
		check := func() {
			if err := f.s.paymentCheckTick(t.Context()); err != nil {
				t.Error(err)
			}
		}
		log := logOf(t, func() {
			if noticeFirst {
				notice()
				check()
			} else {
				check()
				notice()
			}
		})
		got := f.order(t, a.ID)
		mark := fmt.Sprintf("pago depois de cancelado: pagamento duplicado %d", pix)
		if got.Status != orders.StatusCancelled || !got.PaidAt.IsZero() || got.MP.PaymentID != pix || got.MP.Status != before.MP.Status ||
			strings.Count(got.Notes, mark) != 1 || !strings.HasPrefix(got.Notes, before.Notes) {
			t.Fatalf("pedido %s, pago em %v, pagamento %d %q, notas %q", got.Status, got.PaidAt, got.MP.PaymentID, got.MP.Status, got.Notes)
		}
		// O Pix já estava registrado, pendente, desde a criação: a mesma tentativa vira aprovada.
		if at, ok := attemptOf(got, pix); !ok || at.Status != "approved" || len(got.MP.Attempts) != len(before.MP.Attempts) {
			t.Fatalf("tentativas = %+v", got.MP.Attempts)
		}
		if n := soldUnits(f.soldTrades(t)); n != 0 || got.Reserves(time.Now()) {
			t.Fatalf("vendeu %d, reserva %v", n, got.Reserves(time.Now()))
		}
		line := fmt.Sprintf("pagamento %d aprovado com o pedido cancelado", pix)
		if strings.Count(log, line) != 1 || strings.Contains(log, "gravado pela consulta") {
			t.Fatalf("log = %s", log)
		}
		// Aviso primeiro: a consulta nem pergunta. Consulta primeiro: perguntou uma vez.
		if want := map[bool]int{true: 0, false: 1}[noticeFirst]; *calls != want {
			t.Fatalf("buscas = %d, quer %d", *calls, want)
		}
		return got, strings.TrimPrefix(got.Notes, before.Notes)
	}
	n, nNote := run(t, true)
	c, cNote := run(t, false)
	if n.Status != c.Status || nNote != cNote || n.MP.Status != c.MP.Status || n.PaidAt != c.PaidAt {
		t.Fatalf("aviso primeiro: %s %q; consulta primeiro: %s %q", n.Status, nNote, c.Status, cNote)
	}
}

// A marca de outro pagamento com o número parecido não segura a nota deste.
func TestHasDuplicateMark(t *testing.T) {
	notes := "pagamento duplicado 51; pago depois de cancelado: pagamento duplicado 8000, R$ 1,00 em 27/11 11:20"
	for id, want := range map[int64]bool{51: true, 8000: true, 5: false, 800: false, 1: false} {
		if got := hasDuplicateMark(notes, id); got != want {
			t.Errorf("%d: %v", id, got)
		}
	}
}
