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
// do aviso: a consulta acha. Regra do CEO (21/12): o cancelado pago só registra o
// pagamento e vai para Problemas com a nota "pago depois de cancelado". Não vira pago,
// não reserva nem vende estoque, não usa cupom e não manda mensagem.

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

// Cancelado no painel e pago: registra número, valor e data, nota "pago depois de
// cancelado", segue cancelado, sem estoque, e aparece em Problemas no painel.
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
	got := f.order(t, o.ID)
	if *calls != 1 {
		t.Fatalf("buscas = %d", *calls)
	}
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
	// Nada mais muda: cupom, mensagem, envio, pagamento.
	if withoutPark(t, got) != withoutPark(t, before) {
		t.Fatalf("mudou além do registro:\n%s\n%s", withoutPark(t, before), withoutPark(t, got))
	}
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
	if !strings.Contains(log, "pagamento 8 aprovado com o pedido cancelado: registrado, sem estoque nem cupom, ver Problemas no painel") ||
		strings.Contains(log, "gravado pela consulta") || strings.Contains(log, "conferir no Mercado Pago") {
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

// O aviso do mesmo pagamento chega depois da consulta (reenvio do Mercado Pago): o
// pedido segue cancelado, sem estoque e com a nota uma vez.
func TestNoticeAfterParkKeepsCancelled(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	f.approvedFound(8, cardPayment(8, o.ID, "approved", "accredited", 3))
	_ = logOf(t, func() {
		_ = f.s.paymentCheckTick(t.Context())
		if rec := f.webhook(t, "8", testWebhookSecret); rec.Code != http.StatusOK {
			t.Errorf("aviso: %d", rec.Code)
		}
	})
	got := f.order(t, o.ID)
	if got.Status != orders.StatusCancelled || !got.PaidAt.IsZero() || got.MP.PaymentID != 0 || soldUnits(f.soldTrades(t)) != 0 {
		t.Fatalf("depois do aviso: %s, pagamento %d, vendidas %d", got.Status, got.MP.PaymentID, soldUnits(f.soldTrades(t)))
	}
	if strings.Count(got.Notes, "pagamento duplicado 8") != 1 || len(got.MP.Attempts) != 1 {
		t.Fatalf("notas %q, tentativas %d", got.Notes, len(got.MP.Attempts))
	}
}

// Registrar duas vezes o mesmo pagamento não repete a nota nem a tentativa.
func TestParkPaidAfterCancelOnce(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	pay := cardPayment(8, o.ID, "approved", "accredited", 3)
	for range 2 {
		if parked, err := f.s.parkPaidAfterCancel(o.ID, pay); err != nil || !parked {
			t.Fatalf("parked %v, %v", parked, err)
		}
	}
	got := f.order(t, o.ID)
	if strings.Count(got.Notes, "pagamento duplicado 8") != 1 || len(got.MP.Attempts) != 1 {
		t.Fatalf("notas %q, tentativas %d", got.Notes, len(got.MP.Attempts))
	}
	// Pedido que não está cancelado não é registrado aqui: segue a regra do vencido.
	f = checkoutServer(t)
	exp := f.expiredOrder(t, 5*time.Minute)
	if parked, err := f.s.parkPaidAfterCancel(exp.ID, cardPayment(5, exp.ID, "approved", "accredited", 1)); err != nil || parked {
		t.Fatalf("vencido registrado como cancelado: %v %v", parked, err)
	}
	if got := f.order(t, exp.ID); len(got.MP.Attempts) != 0 || got.Notes != exp.Notes {
		t.Fatalf("vencido mudou: %+v %q", got.MP.Attempts, got.Notes)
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
