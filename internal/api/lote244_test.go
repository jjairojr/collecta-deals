package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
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
	if n := f.sold(t); n != 0 {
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

// notice manda o aviso do Mercado Pago e confere o código da resposta.
func (f *checkoutFixture) notice(t *testing.T, id int64, want int) {
	t.Helper()
	if rec := f.webhook(t, strconv.FormatInt(id, 10), testWebhookSecret); rec.Code != want {
		t.Fatalf("aviso = %d %s, esperado %d", rec.Code, rec.Body, want)
	}
}

// wantPaid confere que o pedido ficou pago e baixou units do estoque.
func (f *checkoutFixture) wantPaid(t *testing.T, id string, units int) orders.Order {
	t.Helper()
	o := f.order(t, id)
	if o.Status != orders.StatusPaid || o.PaidAt.IsZero() {
		t.Fatalf("pedido = %s, notas %q", o.Status, o.Notes)
	}
	if got := f.sold(t); got != units {
		t.Fatalf("unidades vendidas = %d, esperado %d", got, units)
	}
	return o
}
