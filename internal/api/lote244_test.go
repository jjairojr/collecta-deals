package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// Lote 244 (G755): o Mercado Pago responde com sucesso e sem conteúdo. Aqui roda o cliente
// de verdade do Mercado Pago, com a rede trocada por respostas de mentira.

type mpReply struct {
	code int
	body string
}

var emptyMPReplies = map[string]mpReply{
	"204":         {http.StatusNoContent, ""},
	"corpo vazio": {http.StatusOK, ""},
	"null":        {http.StatusOK, "null"},
}

// mpWire troca a rede inteira do teste: nada sai daqui.
type mpWire struct {
	now   mpReply
	calls int
}

func (w *mpWire) RoundTrip(r *http.Request) (*http.Response, error) {
	w.calls++
	return &http.Response{StatusCode: w.now.code, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(w.now.body)), Request: r}, nil
}

func realClientOn(t *testing.T, f *checkoutFixture, first mpReply) *mpWire {
	t.Helper()
	wire := &mpWire{now: first}
	before := http.DefaultTransport
	http.DefaultTransport = wire
	t.Cleanup(func() { http.DefaultTransport = before })
	gw, err := mercadopago.New("TEST-token")
	if err != nil {
		t.Fatal(err)
	}
	f.s.Checkout.Gateway = gw
	return wire
}

func TestOrderCreateEmptyMPReplyFailsLikeToday(t *testing.T) {
	down := checkoutServer(t)
	down.gw.fail = true
	today := down.do(t, http.MethodPost, "/api/orders", validOrderBody(1, 25000), storefrontHeaders())

	for name, empty := range emptyMPReplies {
		t.Run(name, func(t *testing.T) {
			f := checkoutServer(t)
			wire := realClientOn(t, f, empty)
			rec := f.do(t, http.MethodPost, "/api/orders", validOrderBody(1, 25000), storefrontHeaders())
			if rec.Code != today.Code || rec.Body.String() != today.Body.String() {
				t.Fatalf("%d %s; hoje, com o Mercado Pago fora: %d %s", rec.Code, rec.Body, today.Code, today.Body)
			}
			if wire.calls != 1 {
				t.Errorf("%d chamadas", wire.calls)
			}
			all, _ := f.s.Checkout.Orders.List()
			if len(all) != 1 || all[0].Status != orders.StatusCancelled || !strings.Contains(all[0].Notes, "resposta vazia do Mercado Pago") {
				t.Fatalf("%+v", all)
			}
			if reserved, _ := f.s.Checkout.Orders.Reserved(time.Now()); len(reserved) != 0 {
				t.Fatalf("segurou estoque: %v", reserved)
			}
		})
	}
}

func mpApproved(o orders.Order, id int64) mpReply {
	return mpReply{http.StatusOK, fmt.Sprintf(`{"id":%d,"status":"approved","external_reference":%q,"transaction_amount":%v,"payment_method_id":"pix"}`, id, o.ID, o.Totals.TotalBRL)}
}

// wantSame confere que a consulta vazia não mudou nada no pedido.
func wantSame(t *testing.T, f *checkoutFixture, before orders.Order) {
	t.Helper()
	was, _ := json.Marshal(before)
	if got, _ := json.Marshal(f.order(t, before.ID)); !bytes.Equal(got, was) {
		t.Fatalf("o pedido mudou:\n%s\n%s", got, was)
	}
	if n := unitsSold(t, f.store); n != 0 {
		t.Fatalf("baixou %d do estoque", n)
	}
}

func TestEmptyPaymentAnswerIsUnknown(t *testing.T) {
	for name, empty := range emptyMPReplies {
		t.Run("aviso e página, "+name, func(t *testing.T) {
			f := checkoutServer(t)
			o := f.createOrder(t)
			wire := realClientOn(t, f, empty)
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
		t.Run("rodada automática, "+name, func(t *testing.T) {
			f := checkoutServer(t)
			o := f.createOrder(t)
			at := time.Now().Add(-lateCheck)
			o, err := f.s.Checkout.Orders.Update(o.ID, func(o *orders.Order) { o.HoldPaid(77, orders.StatusPending, true, at) })
			if err != nil {
				t.Fatal(err)
			}
			wire := realClientOn(t, f, empty)
			log := logOf(t, func() {
				if f.s.paymentCheckTick(t.Context()) == nil {
					t.Error("a falha não voltou")
				}
			})
			if strings.Contains(log, "panic") || !strings.Contains(log, "resposta vazia") {
				t.Errorf("log = %q", log)
			}
			wantSame(t, f, o)
			// A rodada seguinte pergunta de novo, como em qualquer falha.
			wire.now = mpApproved(o, 77)
			if err := f.s.paymentCheckTick(t.Context()); err != nil {
				t.Fatal(err)
			}
			f.wantPaid(t, o.ID, 2)
		})
		t.Run("antes de cobrar o cartão, "+name, func(t *testing.T) {
			f := checkoutServer(t)
			o := f.createOrder(t)
			o, err := f.s.Checkout.Orders.Update(o.ID, func(o *orders.Order) {
				o.MP.SiteCardOpen = &orders.SiteCardSend{Key: "k", At: time.Now().Add(-time.Hour), PaymentID: 77}
				o.MP.RecordAttempt(orders.PaymentAttempt{PaymentID: 77, Status: "in_process"}, time.Now())
			})
			if err != nil {
				t.Fatal(err)
			}
			realClientOn(t, f, empty)
			check := f.s.checkCard(t.Context(), o)
			if check.paid || check.refused != "" || check.searched || !check.blocks(o.MP.SiteCardOpen) {
				t.Fatalf("%+v: vazio não é pago nem recusado, e não libera outra cobrança", check)
			}
			wantSame(t, f, o)
		})
	}
}
