package api

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// G586: o Mercado Pago manda cada aviso de pagamento em dois formatos. O assinado
// (?type=payment&data.id=N, com x-signature) grava; o antigo (Feed, ?topic=payment&id=N)
// chega sem assinatura válida e era recusado com 401, e o Mercado Pago repetia por horas.
// Agora o antigo recebe 200 e segue sem gravar nada.

type orderView struct {
	Status    orders.Status
	PaymentID int64
	MPStatus  string
	Attempts  []string
	Notes     string
	Sold      int
}

func (f *checkoutFixture) view(t *testing.T, id string) orderView {
	t.Helper()
	o := f.order(t, id)
	v := orderView{Status: o.Status, PaymentID: o.MP.PaymentID, MPStatus: o.MP.Status, Notes: o.Notes, Sold: len(f.soldTrades(t))}
	for _, a := range o.MP.Attempts {
		v.Attempts = append(v.Attempts, fmt.Sprintf("%d %s %s", a.PaymentID, a.Status, a.StatusDetail))
	}
	return v
}

// feed manda o aviso no formato antigo, como chega do Mercado Pago (sem corpo).
func (f *checkoutFixture) feed(t *testing.T, paymentID string, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	return f.do(t, http.MethodPost, "/api/orders/mp-webhook?id="+paymentID+"&topic=payment", nil, headers)
}

func feedPix(id int64, orderID, status, detail string) mercadopago.Payment {
	p := cardPayment(id, orderID, status, detail, 1)
	p.Method, p.Type = "pix", "bank_transfer"
	return p
}

// Cada pagamento do formato antigo também chega pelo aviso assinado, e só o assinado
// grava: com o antigo antes, depois ou repetido, o pedido fica igual ao de só o
// assinado, e o antigo nunca muda nada nem lê o Mercado Pago.
func TestFeedNoticeChangesNothingAndSignedRecords(t *testing.T) {
	type step = func(orderID string) mercadopago.Payment
	cases := []struct {
		name     string
		steps    []step
		status   orders.Status
		attempts int
	}{
		{"pix aprovado", []step{func(o string) mercadopago.Payment { return feedPix(41, o, "approved", "accredited") }}, orders.StatusPaid, 1},
		{"cartão aprovado", []step{func(o string) mercadopago.Payment { return cardPayment(42, o, "approved", "accredited", 3) }}, orders.StatusPaid, 1},
		{"cartão recusado", []step{func(o string) mercadopago.Payment {
			return cardPayment(43, o, "rejected", "cc_rejected_other_reason", 1)
		}}, orders.StatusFailed, 1},
		{"pix pendente", []step{func(o string) mercadopago.Payment { return feedPix(44, o, "pending", "pending_waiting_transfer") }}, orders.StatusPending, 1},
		{"pix vencido", []step{func(o string) mercadopago.Payment { return feedPix(45, o, "cancelled", "expired") }}, orders.StatusFailed, 1},
		{"pix pendente e depois aprovado", []step{
			func(o string) mercadopago.Payment { return feedPix(46, o, "pending", "pending_waiting_transfer") },
			func(o string) mercadopago.Payment { return feedPix(46, o, "approved", "accredited") },
		}, orders.StatusPaid, 1},
		{"aprovado e depois estornado", []step{
			func(o string) mercadopago.Payment { return cardPayment(47, o, "approved", "accredited", 1) },
			func(o string) mercadopago.Payment { return cardPayment(47, o, "refunded", "refunded", 1) },
		}, orders.StatusRefunded, 1},
	}
	orderings := []struct {
		name          string
		before, after int // avisos antigos antes e depois de cada assinado
	}{
		{"só o assinado", 0, 0},
		{"antigo antes", 1, 0},
		{"antigo depois", 0, 1},
		{"antigo repetido antes e depois", 3, 2},
	}
	for _, c := range cases {
		var want orderView
		for i, ord := range orderings {
			f := checkoutServer(t)
			o := f.createOrder(t)
			for _, mk := range c.steps {
				pay := mk(o.ID)
				f.gw.payments[pay.ID] = pay
				id := fmt.Sprint(pay.ID)
				old := func() {
					before, gets := f.view(t, o.ID), f.gw.gets
					if rec := f.feed(t, id, nil); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"ok":true`) {
						t.Fatalf("%s, %s: aviso antigo = %d %q", c.name, ord.name, rec.Code, rec.Body.String())
					}
					if after := f.view(t, o.ID); !viewEqual(before, after) || f.gw.gets != gets {
						t.Fatalf("%s, %s: aviso antigo mudou o pedido ou leu o MP:\n%+v\n%+v", c.name, ord.name, before, after)
					}
				}
				for range ord.before {
					old()
				}
				if rec := f.webhook(t, id, testWebhookSecret); rec.Code != http.StatusOK {
					t.Fatalf("%s, %s: aviso assinado = %d", c.name, ord.name, rec.Code)
				}
				for range ord.after {
					old()
				}
			}
			got := f.view(t, o.ID)
			if got.Status != c.status || len(got.Attempts) != c.attempts {
				t.Fatalf("%s, %s: pedido %+v, quer %s com %d tentativas", c.name, ord.name, got, c.status, c.attempts)
			}
			if i == 0 {
				want = got
			} else if !viewEqual(want, got) {
				t.Fatalf("%s, %s: diferente de só o assinado:\n%+v\n%+v", c.name, ord.name, want, got)
			}
		}
	}
}

func viewEqual(a, b orderView) bool {
	return a.Status == b.Status && a.PaymentID == b.PaymentID && a.MPStatus == b.MPStatus &&
		slices.Equal(a.Attempts, b.Attempts) && a.Notes == b.Notes && a.Sold == b.Sold
}

// O 200 vale só para o formato antigo inteiro. Sem assinatura válida, qualquer aviso
// com type ou data.id, ou só com corpo, segue recusado com 401 e sem gravar; o formato
// antigo com assinatura válida grava como antes.
func TestFeedNoticeShape(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	f.gw.payments[51] = cardPayment(51, o.ID, "approved", "accredited", 1)
	refused := []struct {
		path string
		body interface{}
		hdr  map[string]string
	}{
		{"/api/orders/mp-webhook?type=payment&data.id=51", nil, nil},
		{"/api/orders/mp-webhook?topic=payment&id=51&data.id=51", nil, nil},
		{"/api/orders/mp-webhook?topic=payment&id=51&type=payment", nil, nil},
		{"/api/orders/mp-webhook?topic=payment", map[string]interface{}{"type": "payment", "data": map[string]string{"id": "51"}}, nil},
		{"/api/orders/mp-webhook", map[string]interface{}{"type": "payment", "data": map[string]string{"id": "51"}}, nil},
		{"/api/orders/mp-webhook?type=payment&data.id=51", nil, map[string]string{"x-signature": signature("51", "req-1", "errado"), "x-request-id": "req-1"}},
	}
	for _, c := range refused {
		if rec := f.do(t, http.MethodPost, c.path, c.body, c.hdr); rec.Code != http.StatusUnauthorized {
			t.Fatalf("%s: código %d", c.path, rec.Code)
		}
	}
	if got := f.order(t, o.ID); got.Status != orders.StatusPending || len(got.MP.Attempts) != 0 || f.gw.gets != 0 {
		t.Fatalf("aviso sem assinatura mudou o pedido: %+v, %d leituras", got.MP, f.gw.gets)
	}
	// Outro tópico no formato antigo: 200 como antes.
	if rec := f.do(t, http.MethodPost, "/api/orders/mp-webhook?topic=merchant_order&id=9", nil, nil); rec.Code != http.StatusOK {
		t.Fatalf("merchant_order: %d", rec.Code)
	}
	// Formato antigo com assinatura válida: grava, como hoje.
	if rec := f.feed(t, "51", map[string]string{"x-signature": signature("51", "req-1", testWebhookSecret), "x-request-id": "req-1"}); rec.Code != http.StatusOK {
		t.Fatalf("antigo assinado: %d", rec.Code)
	}
	if got := f.order(t, o.ID); got.Status != orders.StatusPaid || f.gw.gets != 1 {
		t.Fatalf("antigo assinado não gravou: %+v", got.MP)
	}
}

// Sem o segredo configurado, nada passa, nem o formato antigo: fica o 401 de hoje.
func TestFeedNoticeWithoutSecretStillRefused(t *testing.T) {
	f := checkoutServer(t)
	f.s.Checkout.WebhookSecret = ""
	o := f.createOrder(t)
	f.gw.payments[61] = cardPayment(61, o.ID, "approved", "accredited", 1)
	if rec := f.feed(t, "61", nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("código %d", rec.Code)
	}
}
