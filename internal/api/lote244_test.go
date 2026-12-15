package api

import (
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
