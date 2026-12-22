package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// G926: o Pago de um cancelado pergunta ao Mercado Pago pelo pagamento N antes de aceitar.
// O Mercado Pago aqui é o fakeGateway do teste, com reviveGateway por cima para simular
// queda, demora e resposta trocada. Nada de token nem Mercado Pago de verdade.

// reviveGateway conta as consultas e guarda o prazo de cada uma.
type reviveGateway struct {
	*fakeGateway
	cmu       sync.Mutex
	asked     []int64
	deadlines []time.Duration
	get       func(ctx context.Context, id int64) (mercadopago.Payment, error)
}

func (g *reviveGateway) GetPayment(ctx context.Context, id int64) (mercadopago.Payment, error) {
	g.cmu.Lock()
	g.asked = append(g.asked, id)
	if d, ok := ctx.Deadline(); ok {
		g.deadlines = append(g.deadlines, time.Until(d))
	}
	get := g.get
	g.cmu.Unlock()
	if get != nil {
		return get(ctx, id)
	}
	return g.fakeGateway.GetPayment(ctx, id)
}

// parkedForCheck deixa o pedido cancelado com o 8 pago depois e põe o reviveGateway.
func (f *checkoutFixture) parkedForCheck(t *testing.T) (orders.Order, *reviveGateway) {
	t.Helper()
	o := f.cancelledOrder(t, 5*time.Minute)
	parked := f.park(t, cardPayment(8, o.ID, "approved", "accredited", 3))
	gw := &reviveGateway{fakeGateway: f.gw}
	f.s.Checkout.Gateway = gw
	return parked, gw
}

func orderJSON(t *testing.T, o orders.Order) string {
	t.Helper()
	b, err := json.Marshal(o)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// unchanged confere o 409 com o texto da recusa e o pedido igual, byte a byte, com as
// tentativas e a data de mudança. Devolve o log.
func (f *checkoutFixture) unchanged(t *testing.T, before orders.Order, want string) string {
	t.Helper()
	sold := soldUnits(f.soldTrades(t))
	code, body, log := f.toPaid(t, before.ID)
	if code != http.StatusConflict || strings.TrimSpace(body) != want {
		t.Fatalf("resposta %d %q, esperava %q", code, body, want)
	}
	if got := f.order(t, before.ID); orderJSON(t, got) != orderJSON(t, before) {
		t.Fatalf("o pedido mudou na recusa:\n%s\n%s", orderJSON(t, before), orderJSON(t, got))
	}
	if n := soldUnits(f.soldTrades(t)); n != sold {
		t.Fatalf("vendeu na recusa: %d → %d", sold, n)
	}
	return log
}

// noBuyer confere que o log não leva dado de quem pagou.
func noBuyer(t *testing.T, log string, o orders.Order) {
	t.Helper()
	for _, v := range []string{o.Buyer.Name, o.Buyer.Email, o.Buyer.Phone, o.Buyer.CPF} {
		if v != "" && strings.Contains(log, v) {
			t.Fatalf("log com dado de quem pagou (%q): %s", v, log)
		}
	}
}

// N devolvido no Mercado Pago, sem o aviso ter chegado: a consulta grava o "refunded" e a
// trava 1 recusa com o texto que já existe. O pedido segue cancelado, sem venda.
func TestReviveRefundedAtMercadoPago(t *testing.T) {
	f := checkoutServer(t)
	before, gw := f.parkedForCheck(t)
	if a, _ := attemptOf(before, 8); a.Status != "approved" {
		t.Fatalf("antes: %+v", a)
	}
	f.approvedFound(8, cardPayment(8, before.ID, "refunded", "refunded", 3))
	f.refused(t, before, "o pagamento pago depois de cancelado não está mais aprovado no Mercado Pago")
	got := f.order(t, before.ID)
	if a, _ := attemptOf(got, 8); a.Status != "refunded" || got.Status != orders.StatusCancelled || got.MP.PaymentID == 8 {
		t.Fatalf("depois: %s %+v %+v", got.Status, a, got.MP)
	}
	if len(gw.asked) != 1 || gw.asked[0] != 8 {
		t.Fatalf("consultas = %v", gw.asked)
	}
}

// O Mercado Pago com erro: 409 com o texto da recusa, nada muda, e o log leva só o
// número do pagamento e o HTTP.
func TestReviveMercadoPagoError(t *testing.T) {
	f := checkoutServer(t)
	before, gw := f.parkedForCheck(t)
	gw.get = func(context.Context, int64) (mercadopago.Payment, error) {
		return mercadopago.Payment{}, errors.New("mercadopago payment 8: HTTP 500")
	}
	log := f.unchanged(t, before, reviveCheckFailed(8))
	if !strings.Contains(log, "pedido #1: Pago recusado, consulta do pagamento 8 falhou (G926): mercadopago payment 8: HTTP 500") {
		t.Fatalf("log = %s", log)
	}
	noBuyer(t, log, before)
}

// O Mercado Pago sem resposta: a consulta tem prazo de 5 s e, vencido, recusa sem mudar nada.
func TestReviveMercadoPagoTimeout(t *testing.T) {
	f := checkoutServer(t)
	before, gw := f.parkedForCheck(t)
	gw.get = func(ctx context.Context, _ int64) (mercadopago.Payment, error) {
		select {
		case <-ctx.Done():
			return mercadopago.Payment{}, errors.New("mercadopago payment 8: timeout")
		case <-time.After(30 * time.Second):
			return mercadopago.Payment{}, errors.New("sem prazo")
		}
	}
	start := time.Now()
	log := f.unchanged(t, before, reviveCheckFailed(8))
	if took := time.Since(start); took < reviveCheckTimeout || took > reviveCheckTimeout+2*time.Second {
		t.Fatalf("demorou %v", took)
	}
	if reviveCheckTimeout != 5*time.Second || len(gw.deadlines) != 1 || gw.deadlines[0] > 5*time.Second || gw.deadlines[0] < 4*time.Second {
		t.Fatalf("prazo %v, consultas %v", reviveCheckTimeout, gw.deadlines)
	}
	if !strings.Contains(log, "consulta do pagamento 8 falhou (G926): mercadopago payment 8: timeout") {
		t.Fatalf("log = %s", log)
	}
	noBuyer(t, log, before)
}

// A resposta de outro pagamento, ou de N em outro pedido, também recusa sem mudar nada.
func TestReviveMercadoPagoWrongPayment(t *testing.T) {
	f := checkoutServer(t)
	before, gw := f.parkedForCheck(t)
	gw.get = func(context.Context, int64) (mercadopago.Payment, error) {
		return cardPayment(9, before.ID, "approved", "accredited", 3), nil
	}
	log := f.unchanged(t, before, reviveCheckFailed(8))
	if !strings.Contains(log, "a consulta do pagamento 8 devolveu o pagamento 9 (G926)") {
		t.Fatalf("log = %s", log)
	}
	gw.get = func(context.Context, int64) (mercadopago.Payment, error) {
		return cardPayment(8, "outro-pedido", "approved", "accredited", 3), nil
	}
	log = f.unchanged(t, before, reviveCheckFailed(8))
	if !strings.Contains(log, "o pagamento 8 é de outro pedido no Mercado Pago (G926)") {
		t.Fatalf("log = %s", log)
	}
	noBuyer(t, log, before)
}

// O texto da recusa é o da Designer, sem estorno nem devolução, com o nº do pagamento.
func TestReviveCheckFailedText(t *testing.T) {
	want := "não deu para conferir o pagamento nº 8 no Mercado Pago agora. Nada mudou no pedido. Tente passar para Pago de novo em alguns minutos"
	if got := reviveCheckFailed(8); got != want {
		t.Fatalf("texto = %q", got)
	}
}

// Sem Mercado Pago configurado não dá para conferir: recusa.
func TestReviveWithoutGateway(t *testing.T) {
	f := checkoutServer(t)
	before, _ := f.parkedForCheck(t)
	f.s.Checkout.Gateway = nil
	if log := f.unchanged(t, before, reviveCheckFailed(8)); !strings.Contains(log, "sem Mercado Pago para conferir o pagamento 8 (G926)") {
		t.Fatalf("log = %s", log)
	}
}

// N aprovado no Mercado Pago: passa, com uma consulta só, de prazo 5 s. O aviso
// "refunded" que chega depois leva o pedido a Estornado e devolve o estoque.
func TestReviveApprovedAtMercadoPago(t *testing.T) {
	f := checkoutServer(t)
	before, gw := f.parkedForCheck(t)
	code, body, _ := f.toPaid(t, before.ID)
	if code != http.StatusOK {
		t.Fatalf("resposta %d %s", code, body)
	}
	got := f.order(t, before.ID)
	if got.Status != orders.StatusPaid || got.MP.PaymentID != 8 || got.Revived == nil {
		t.Fatalf("pedido %s, mp %+v", got.Status, got.MP)
	}
	if len(gw.asked) != 1 || gw.asked[0] != 8 || gw.deadlines[0] > 5*time.Second || gw.deadlines[0] < 4*time.Second {
		t.Fatalf("consultas %v, prazos %v", gw.asked, gw.deadlines)
	}
	if n := soldUnits(f.soldTrades(t)); n != 2 {
		t.Fatalf("vendidas %d", n)
	}
	f.approvedFound(8, cardPayment(8, before.ID, "refunded", "refunded", 3))
	_ = logOf(t, func() { _ = f.webhook(t, "8", testWebhookSecret) })
	back := f.order(t, before.ID)
	if back.Status != orders.StatusRefunded || back.HoldsStock() || back.StockReturnedAt.IsZero() {
		t.Fatalf("devolvido: %s, segura estoque %v", back.Status, back.HoldsStock())
	}
}

// A trava 1 que já recusa pelo que está gravado não consulta o Mercado Pago.
func TestReviveNoCheckWhenParkedNoteMissing(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	gw := &reviveGateway{fakeGateway: f.gw}
	f.s.Checkout.Gateway = gw
	f.refused(t, f.order(t, o.ID), `o pedido não tem a nota "pago depois de cancelado"`)
	if len(gw.asked) != 0 {
		t.Fatalf("consultou %v", gw.asked)
	}
}

// Dentro da transação, o pagamento da trava 1 tem de ser o conferido: se outro aparecer
// entre a consulta e a transação, recusa.
func TestReviveNeedsCheckedPayment(t *testing.T) {
	f := checkoutServer(t)
	before, _ := f.parkedForCheck(t)
	o := before
	bad, _, _, err := f.s.revive(&o, nil, o.Notes, 0, time.Now())
	if err != nil || bad != reviveCheckFailed(8) {
		t.Fatalf("bad %q, err %v", bad, err)
	}
	if o.Status != orders.StatusCancelled || o.Revived != nil {
		t.Fatalf("mudou: %s", o.Status)
	}
}
