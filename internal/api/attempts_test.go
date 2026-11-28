package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

func cardPayment(id int64, orderID, status, detail string, installments int) mercadopago.Payment {
	return mercadopago.Payment{ID: id, Status: status, StatusDetail: detail, ExternalReference: orderID, AmountBRL: 512,
		Method: "master", Type: "credit_card", Installments: installments, CreatedAt: time.Date(2026, 11, 27, 14, 20, 0, 0, time.UTC)}
}

// Caso de 27/11: o site cancela o pedido quando a pessoa tenta de novo, e a
// recusa do cartão que chega depois era jogada fora.
func TestRejectionOfCancelledOrderIsRecorded(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	if _, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) { x.Status = orders.StatusCancelled }); err != nil {
		t.Fatal(err)
	}
	f.gw.payments[7] = cardPayment(7, o.ID, "rejected", "cc_rejected_high_risk", 6)
	f.webhook(t, "7", testWebhookSecret)
	got, _ := f.s.Checkout.Orders.Get(o.ID)
	if got.Status != orders.StatusCancelled || got.MP.PaymentID != 0 || got.MP.Status != "" {
		t.Fatalf("a recusa não muda o pedido cancelado: %+v", got.MP)
	}
	if len(got.MP.Attempts) != 1 {
		t.Fatalf("tentativas = %+v", got.MP.Attempts)
	}
	a := got.MP.Attempts[0]
	if a.PaymentID != 7 || a.Status != "rejected" || a.StatusDetail != "cc_rejected_high_risk" || a.Installments != 6 || a.Method != "master" ||
		a.Type != "credit_card" || a.AmountBRL != 512 || a.OrderStatus != orders.StatusCancelled || a.CreatedAt.IsZero() || a.FirstSeenAt.IsZero() {
		t.Fatalf("tentativa = %+v", a)
	}
}

func TestExpiredAndPaidOrdersRecordAttempts(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	if _, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) { x.ExpiresAt = time.Now().Add(-time.Hour) }); err != nil {
		t.Fatal(err)
	}
	f.gw.payments[1] = cardPayment(1, o.ID, "rejected", "cc_rejected_other_reason", 3)
	f.webhook(t, "1", testWebhookSecret)
	f.gw.payments[2] = cardPayment(2, o.ID, "approved", "accredited", 6)
	f.webhook(t, "2", testWebhookSecret)
	f.gw.payments[3] = cardPayment(3, o.ID, "rejected", "cc_rejected_duplicated_payment", 1)
	f.webhook(t, "3", testWebhookSecret)
	got, _ := f.s.Checkout.Orders.Get(o.ID)
	if got.Status != orders.StatusPaid || got.MP.PaymentID != 2 || got.MP.Installments != 6 || len(got.MP.Attempts) != 3 {
		t.Fatalf("pedido = %s %+v", got.Status, got.MP)
	}
	for i, want := range []orders.Status{orders.StatusExpired, orders.StatusFailed, orders.StatusPaid} {
		if got.MP.Attempts[i].OrderStatus != want {
			t.Errorf("tentativa %d com o pedido %s, quer %s", i+1, got.MP.Attempts[i].OrderStatus, want)
		}
	}
}

// O Mercado Pago avisa o mesmo pagamento várias vezes: é uma tentativa só, com o
// resultado mais novo.
func TestRepeatedNoticeIsOneAttempt(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	f.gw.payments[5] = cardPayment(5, o.ID, "in_process", "pending_review_manual", 2)
	f.webhook(t, "5", testWebhookSecret)
	f.webhook(t, "5", testWebhookSecret)
	f.gw.payments[5] = cardPayment(5, o.ID, "rejected", "cc_rejected_high_risk", 2)
	f.webhook(t, "5", testWebhookSecret)
	got, _ := f.s.Checkout.Orders.Get(o.ID)
	if len(got.MP.Attempts) != 1 || got.MP.Attempts[0].Status != "rejected" || got.MP.Attempts[0].OrderStatus != orders.StatusPending || got.MP.Attempts[0].LastSeenAt.Before(got.MP.Attempts[0].FirstSeenAt) {
		t.Fatalf("tentativas = %+v", got.MP.Attempts)
	}
}

func TestAttemptsAreCapped(t *testing.T) {
	var mp orders.MP
	for i := int64(1); i <= orders.MaxPaymentAttempts+5; i++ {
		mp.RecordAttempt(orders.PaymentAttempt{PaymentID: i, Status: "rejected"}, time.Now())
	}
	if len(mp.Attempts) != orders.MaxPaymentAttempts || mp.Attempts[0].PaymentID != 6 {
		t.Fatalf("guardadas %d, primeira %d", len(mp.Attempts), mp.Attempts[0].PaymentID)
	}
}

// A tentativa não aparece para o cliente, e o que se guarda não tem cartão.
func TestAttemptsStayInternalAndWithoutCardData(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	f.gw.payments[9] = cardPayment(9, o.ID, "rejected", "cc_rejected_call_for_authorize", 4)
	f.webhook(t, "9", testWebhookSecret)
	if body := f.do(t, http.MethodGet, "/api/orders/"+o.ID, nil, nil).Body.String(); strings.Contains(body, "attempts") || strings.Contains(body, "cc_rejected") || strings.Contains(body, "installments") {
		t.Fatalf("vazou para a página do pedido: %s", body)
	}
	got, _ := f.s.Checkout.Orders.Get(o.ID)
	data, _ := json.Marshal(got.MP.Attempts[0])
	var fields map[string]any
	_ = json.Unmarshal(data, &fields)
	allowed := map[string]bool{"paymentID": true, "status": true, "statusDetail": true, "method": true, "type": true, "installments": true,
		"amountBRL": true, "orderStatus": true, "createdAt": true, "firstSeenAt": true, "lastSeenAt": true}
	for k := range fields {
		if !allowed[k] {
			t.Errorf("campo novo na tentativa: %s (cartão e comprador não entram)", k)
		}
	}
}
