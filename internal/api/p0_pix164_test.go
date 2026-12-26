package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// P0 #164: Pix do site pago, leitura do Mercado Pago falhando, pedido vencido com os
// itens de volta à loja. Com a leitura de volta, os dois caminhos gravam o pagamento:
// o JA PAGUEI (GET com ?payment_id, handleOrderGet) e a consulta do vencido
// (checkExpiredOrder). Uma vez só, e oversold se a unidade já é de outro.

const unreadableErr = "mercadopago payment 5001: resposta ilegível"

// expireAgo vence o pedido há ago, com o Pix junto.
func (f *checkoutFixture) expireAgo(t *testing.T, id string, ago time.Duration) {
	t.Helper()
	past := time.Now().Add(-ago)
	if _, err := f.s.Checkout.Orders.Update(id, func(o *orders.Order) {
		o.ExpiresAt = past
		if o.MP.Pix != nil {
			o.MP.Pix.ExpiresAt = past
		}
	}); err != nil {
		t.Fatal(err)
	}
}

func (f *checkoutFixture) alreadyPaid(t *testing.T, id string) publicOrder {
	t.Helper()
	rec := f.do(t, http.MethodGet, "/api/orders/"+id+"?payment_id="+strconv.FormatInt(testPixID, 10), nil, storefrontHeaders())
	var pub publicOrder
	if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &pub) != nil {
		t.Fatalf("JA PAGUEI: %d %s", rec.Code, rec.Body)
	}
	return pub
}

func wantPaidOnce(t *testing.T, f *checkoutFixture, id string) {
	t.Helper()
	o := f.order(t, id)
	if o.Status != orders.StatusPaid || o.PaidAt.IsZero() || o.MP.PaymentID != testPixID || f.sold(t) != 2 || strings.Contains(o.Notes, "duplicado") {
		t.Fatalf("pedido %s, pagamento %d, vendidos %d, notas %q", o.Status, o.MP.PaymentID, f.sold(t), o.Notes)
	}
}

func TestP0Pix164AlreadyPaidAfterExpiry(t *testing.T) {
	f, gw, id := pixReadServer(t)
	f.expire(t, id)
	gw.move(testPixID, "approved", "accredited")
	if pub, _ := f.public(t, id); pub.Status != orders.StatusExpired || f.sold(t) != 0 || pub.Pix == nil || pub.Pix.PaymentID != testPixID {
		t.Fatalf("antes do toque: %s, vendidos %d, pix %+v", pub.Status, f.sold(t), pub.Pix)
	}
	// O MP fora: o toque não muda nada e o pedido segue vencido.
	gw.down = errors.New(unreadableErr)
	if pub := f.alreadyPaid(t, id); pub.Status != orders.StatusExpired || f.sold(t) != 0 {
		t.Fatalf("com a leitura falhando: %s, vendidos %d", pub.Status, f.sold(t))
	}
	gw.down = nil
	if pub := f.alreadyPaid(t, id); pub.Status != orders.StatusPaid {
		t.Fatalf("depois do toque: %s", pub.Status)
	}
	wantPaidOnce(t, f, id)
	// Outro toque, o aviso do MP e a consulta do vencido não baixam de novo.
	f.alreadyPaid(t, id)
	f.notify(t, testPixID)
	f.answer(mercadopago.PaymentResult{ID: testPixID, Status: "approved", StatusDetail: "accredited"})
	if err := f.s.checkExpiredOrder(t.Context(), f.order(t, id)); err != nil {
		t.Fatal(err)
	}
	wantPaidOnce(t, f, id)
}

func TestP0Pix164AlreadyPaidAfterExpiryUnitTaken(t *testing.T) {
	f, gw, id := pixReadServer(t)
	f.expire(t, id)
	other := mustCreate(t, f, otherBuyer(validOrderBody(2, 25000)))
	gw.move(testPixID, "approved", "accredited")
	if pub := f.alreadyPaid(t, id); pub.Status != orders.StatusOversold {
		t.Fatalf("depois do toque: %s", pub.Status)
	}
	o := f.order(t, id)
	if o.MP.PaymentID != testPixID || !strings.Contains(o.Notes, "pagamento 5001 aprovado com o pedido já vencido") || !strings.Contains(o.Notes, takenNote) || f.sold(t) != 0 {
		t.Fatalf("oversold: %s %q, vendidos %d", o.Status, o.Notes, f.sold(t))
	}
	if b := f.order(t, other.ID); !b.Reserves(time.Now()) {
		t.Fatalf("o outro comprador perdeu a reserva: %s", b.Status)
	}
	f.alreadyPaid(t, id)
	if again := f.order(t, id); again.Status != o.Status || again.Notes != o.Notes || f.sold(t) != 0 {
		t.Fatalf("toque repetido mudou o pedido: %s %q", again.Status, again.Notes)
	}
}

// Como foi o #164: a consulta do vencido acha o aprovado e a leitura falha. O pedido
// segue sem consulta gravada e a rodada seguinte tenta de novo; com a leitura de volta,
// grava o pagamento.
func TestP0Pix164ExpiredCheckRetriesUntilTheReadWorks(t *testing.T) {
	f, gw, id := pixReadServer(t)
	if o := f.order(t, id); o.MP.PreferenceID == "" {
		t.Fatal("pedido com Pix do site sem PreferenceID: a consulta do vencido não pegaria")
	}
	f.expireAgo(t, id, 5*time.Minute)
	gw.move(testPixID, "approved", "accredited")
	calls := f.answer(mercadopago.PaymentResult{ID: testPixID, Status: "approved", StatusDetail: "accredited"})
	gw.down = errors.New(unreadableErr)
	log := captureStdout(t, func() {
		if err := f.s.paymentCheckTick(t.Context()); err == nil {
			t.Error("rodada sem erro com a leitura falhando")
		}
	})
	if o := f.order(t, id); o.Status != orders.StatusPending || !o.MP.CheckedAt.IsZero() || f.sold(t) != 0 {
		t.Fatalf("com a leitura falhando: %s, consulta %v, vendidos %d", o.Status, o.MP.CheckedAt, f.sold(t))
	}
	if !strings.Contains(log, "ler o pagamento 5001: "+unreadableErr) {
		t.Fatalf("log = %s", log)
	}
	gw.down = nil
	if err := f.s.paymentCheckTick(t.Context()); err != nil {
		t.Fatal(err)
	}
	wantPaidOnce(t, f, id)
	if *calls != 2 {
		t.Fatalf("buscas = %d", *calls)
	}
	// A busca repetida e o JA PAGUEI depois não baixam de novo.
	if err := f.s.checkExpiredOrder(t.Context(), f.order(t, id)); err != nil {
		t.Fatal(err)
	}
	f.alreadyPaid(t, id)
	wantPaidOnce(t, f, id)
}

func TestP0Pix164AlreadyPaidLogsTheReadFailure(t *testing.T) {
	f, gw, id := pixReadServer(t)
	f.expire(t, id)
	o := f.order(t, id)
	gw.down = errors.New(unreadableErr)
	log := captureStdout(t, func() { f.alreadyPaid(t, id) })
	if !strings.Contains(log, "consulta com payment_id: "+unreadableErr) {
		t.Fatalf("log = %q", log)
	}
	for _, secret := range []string{o.ID, o.Buyer.Name, o.Buyer.Email, o.Buyer.Phone, o.Buyer.CPF} {
		if secret != "" && strings.Contains(log, secret) {
			t.Errorf("log com %q: %s", secret, log)
		}
	}
	// Número que o Mercado Pago não conhece não vai para o log.
	gw.down = errors.New("mercadopago payment 5001: HTTP 404")
	if log := captureStdout(t, func() { f.alreadyPaid(t, id) }); strings.Contains(log, "consulta com payment_id") {
		t.Fatalf("404 no log: %q", log)
	}
}
