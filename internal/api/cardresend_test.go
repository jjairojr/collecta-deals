package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// slowCard segura a cobrança até release e diz quando ela começou.
func slowCard(gw *cardGatewayFake, status string) (started chan struct{}, release chan struct{}) {
	started, release = make(chan struct{}, 10), make(chan struct{})
	gw.reply = func(in mercadopago.CardPaymentInput) (mercadopago.CardPayment, error) {
		started <- struct{}{}
		<-release
		return mercadopago.CardPayment{Payment: mercadopago.Payment{
			ID: 900 + gw.counter, Status: status, StatusDetail: "motivo", ExternalReference: in.OrderID, AmountBRL: in.AmountBRL,
		}}, nil
	}
	return started, release
}

func TestCardResentTogetherChargesOnce(t *testing.T) {
	for _, status := range []string{"approved", "rejected"} {
		t.Run(status, func(t *testing.T) {
			f, gw := cardServer(t, true, "APP_USR-pub")
			started, release := slowCard(gw, status)
			id := createCardOrder(t, f, cardOrderBody()).ID
			replies := make([]*httptest.ResponseRecorder, 5)
			var wg sync.WaitGroup
			for i := range replies {
				wg.Go(func() {
					replies[i] = f.do(t, http.MethodPost, "/api/orders/"+id+"/card", payBody(1), storefrontHeaders())
				})
			}
			<-started
			time.Sleep(50 * time.Millisecond)
			close(release)
			wg.Wait()
			replies = append(replies, f.do(t, http.MethodPost, "/api/orders/"+id+"/card", payBody(1), storefrontHeaders()))
			for i, rec := range replies {
				if rec.Code != http.StatusOK || rec.Body.String() != replies[0].Body.String() || !strings.Contains(rec.Body.String(), status) {
					t.Fatalf("resposta %d: %d %s", i, rec.Code, rec.Body.String())
				}
			}
			o, _ := f.s.Checkout.Orders.Get(id)
			if len(gw.inputs) != 1 || o.MP.SiteCardTries != 1 || len(o.MP.Attempts) != 1 {
				t.Fatalf("cobranças %d, pedido %+v", len(gw.inputs), o.MP)
			}
			saved, _ := json.Marshal(o)
			if strings.Contains(string(saved), "tok-1") || strings.Contains(gw.inputs[0].IdempotencyKey, "tok-1") {
				t.Fatalf("código do cartão exposto: %s %s", gw.inputs[0].IdempotencyKey, saved)
			}
		})
	}
}

func TestCardKeepsChargingWhenBrowserDrops(t *testing.T) {
	f, gw := cardServer(t, true, "APP_USR-pub")
	started, release := slowCard(gw, "approved")
	id := createCardOrder(t, f, cardOrderBody()).ID
	body, _ := json.Marshal(payBody(1))
	ctx, drop := context.WithCancel(context.Background())
	req := httptest.NewRequestWithContext(ctx, http.MethodPost, "/api/orders/"+id+"/card", bytes.NewReader(body))
	for k, v := range storefrontHeaders() {
		req.Header.Set(k, v)
	}
	ended := make(chan struct{})
	go func() {
		defer close(ended)
		f.s.Handler().ServeHTTP(httptest.NewRecorder(), req)
	}()
	<-started
	drop()
	close(release)
	rec := f.do(t, http.MethodPost, "/api/orders/"+id+"/card", payBody(1), storefrontHeaders())
	<-ended
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"approved"`) || len(gw.inputs) != 1 {
		t.Fatalf("%d %s, cobranças %d", rec.Code, rec.Body.String(), len(gw.inputs))
	}
}

func TestCardResentAfterUnknownResultDoesNotCharge(t *testing.T) {
	for _, tc := range []struct {
		name    string
		restart bool
		reply   func(mercadopago.CardPaymentInput) (mercadopago.CardPayment, error)
	}{
		{"sem resposta", false, func(mercadopago.CardPaymentInput) (mercadopago.CardPayment, error) {
			return mercadopago.CardPayment{}, errors.New("mercadopago pagamento: falha de rede")
		}},
		{"erro interno", false, func(mercadopago.CardPaymentInput) (mercadopago.CardPayment, error) { panic("teste") }},
		{"servidor reiniciou", true, func(mercadopago.CardPaymentInput) (mercadopago.CardPayment, error) {
			return mercadopago.CardPayment{}, errors.New("mercadopago pagamento: falha de rede")
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f, gw := cardServer(t, true, "APP_USR-pub")
			gw.reply = tc.reply
			id := createCardOrder(t, f, cardOrderBody()).ID
			for range 2 {
				rec := f.do(t, http.MethodPost, "/api/orders/"+id+"/card", payBody(1), storefrontHeaders())
				if rec.Code != http.StatusBadGateway || !strings.Contains(rec.Body.String(), `"mayHaveCharged":true`) {
					t.Fatalf("%d %s", rec.Code, rec.Body.String())
				}
				if tc.restart {
					f.s.cards.sent = nil
				}
			}
			if len(gw.inputs) != 1 {
				t.Fatalf("cobranças %d", len(gw.inputs))
			}
			gw.reply = nil
			rec := f.do(t, http.MethodPost, "/api/orders/"+id+"/card", payToken("tok-2", 1), storefrontHeaders())
			if o, _ := f.s.Checkout.Orders.Get(id); rec.Code != http.StatusOK || o.Status != orders.StatusPaid || len(gw.inputs) != 2 {
				t.Fatalf("novo toque: %d %s, cobranças %d", rec.Code, rec.Body.String(), len(gw.inputs))
			}
		})
	}
}

func TestCardSendsForgetOldReplies(t *testing.T) {
	var c cardSends
	now := time.Now()
	old, _ := c.open("a", now)
	if same, first := c.open("a", now.Add(cardKeep-time.Second)); first || same != old {
		t.Fatal("a repetição abriu outro envio")
	}
	if _, first := c.open("b", now.Add(cardKeep)); !first || len(c.sent) != 1 {
		t.Fatalf("na memória: %d", len(c.sent))
	}
}
