package api

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/orders"
)

// Lote 250 (G759): o Mercado Pago responde com sucesso, mas sem o número do pagamento.
// Mesma rede de mentira do lote 244.

func TestOrderCreateMPReplyWithoutLinkFailsLikeToday(t *testing.T) {
	down := checkoutServer(t)
	down.gw.fail = true
	today := down.do(t, http.MethodPost, "/api/orders", validOrderBody(1, 25000), storefrontHeaders())

	for name, body := range map[string]string{
		"{}":         `{}`,
		"sem link":   `{"id":"pref-1"}`,
		"sem número": `{"init_point":"https://mp.example/1"}`,
	} {
		t.Run(name, func(t *testing.T) {
			f := checkoutServer(t)
			wire := realClientOn(t, f, mpReply{http.StatusCreated, body})
			rec := f.do(t, http.MethodPost, "/api/orders", validOrderBody(1, 25000), storefrontHeaders())
			if rec.Code != today.Code || rec.Body.String() != today.Body.String() {
				t.Fatalf("%d %s; hoje, com o Mercado Pago fora: %d %s", rec.Code, rec.Body, today.Code, today.Body)
			}
			if wire.calls != 1 {
				t.Errorf("%d chamadas", wire.calls)
			}
			all, _ := f.s.Checkout.Orders.List()
			if len(all) != 1 || all[0].Status != orders.StatusCancelled || all[0].MP.PreferenceID != "" || !strings.Contains(all[0].Notes, "sem número ou sem link") {
				t.Fatalf("%+v", all)
			}
			if reserved, _ := f.s.Checkout.Orders.Reserved(time.Now()); len(reserved) != 0 {
				t.Fatalf("segurou estoque: %v", reserved)
			}
		})
	}
}

func TestPaymentNoticeWithoutIDComesBack(t *testing.T) {
	for name, body := range map[string]string{
		"{}":         `{}`,
		"sem número": `{"status":"approved","transaction_amount":250,"payment_method_id":"pix"}`,
	} {
		t.Run(name, func(t *testing.T) {
			f := checkoutServer(t)
			o := f.createOrder(t)
			wire := realClientOn(t, f, mpReply{http.StatusOK, body})
			// Sem 200, o Mercado Pago manda o aviso de novo.
			f.notice(t, 77, http.StatusInternalServerError)
			if rec := f.do(t, http.MethodGet, "/api/orders/"+o.ID+"?payment_id=77", nil, storefrontHeaders()); rec.Code != http.StatusOK {
				t.Fatalf("página do pedido: %d %s", rec.Code, rec.Body)
			}
			wantSame(t, f, o)
			wire.now = mpApproved(o, 77)
			f.notice(t, 77, http.StatusOK)
			f.wantPaid(t, o.ID, 2)
		})
	}
	// Pagamento de fora do site, com número e sem pedido, segue aceito: não fica voltando.
	t.Run("de fora do site", func(t *testing.T) {
		f := checkoutServer(t)
		o := f.createOrder(t)
		realClientOn(t, f, mpReply{http.StatusOK, `{"id":77,"status":"approved","transaction_amount":250}`})
		f.notice(t, 77, http.StatusOK)
		wantSame(t, f, o)
	})
}

// Antes, a busca {} contava como "nenhum pagamento": passado o prazo do envio em aberto,
// o site cobrava de novo.
func TestSearchWithoutListDoesNotFreeAnotherCharge(t *testing.T) {
	for name, tc := range map[string]struct {
		body  string
		known bool
		free  bool
	}{
		"{}":                         {`{}`, false, false},
		"pagamento sem número":       {`{"results":[{"status":"approved"}]}`, false, false},
		"{} com pagamento conhecido": {`{}`, true, false},
		"nenhum pagamento":           {`{"paging":{"total":0},"results":[]}`, false, true},
	} {
		t.Run(name, func(t *testing.T) {
			f := checkoutServer(t)
			o := f.createOrder(t)
			o, err := f.s.Checkout.Orders.Update(o.ID, func(o *orders.Order) {
				o.MP.SiteCardOpen = &orders.SiteCardSend{Key: "k", At: time.Now().Add(-time.Hour)}
				if tc.known {
					o.MP.SiteCardOpen.PaymentID = 77
					o.MP.RecordAttempt(orders.PaymentAttempt{PaymentID: 77, Status: "in_process"}, time.Now())
				}
			})
			if err != nil {
				t.Fatal(err)
			}
			realClientOn(t, f, mpReply{http.StatusOK, tc.body})
			check := f.s.checkCard(t.Context(), o)
			if check.paid || check.refused != "" || check.open != tc.known || check.searched != tc.free || check.blocks(o.MP.SiteCardOpen) == tc.free {
				t.Fatalf("%+v", check)
			}
			wantSame(t, f, o)
		})
	}
}

// O lembrete de pedido só sai com a certeza de que ninguém pagou.
func TestReminderWaitsWhenSearchHasNoList(t *testing.T) {
	for body, free := range map[string]bool{`{}`: false, `{"results":[{}]}`: false, `{"results":[]}`: true} {
		f := checkoutServer(t)
		o := f.createOrder(t)
		realClientOn(t, f, mpReply{http.StatusOK, body})
		if why := f.s.reminderPayment(t.Context(), o); (why == "") != free {
			t.Errorf("%s: %q", body, why)
		}
	}
}
