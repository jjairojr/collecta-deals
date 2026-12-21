package api

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strings"
	"sync"
	"testing"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// Lote 120: o pedido que o 117 cancela tem o Pix pendente cancelado no Mercado Pago, uma
// vez só, sem travar o cancelamento. Nunca pagamento aprovado, cartão nem pedido pago.

type pixCancelFake struct {
	*cardGatewayFake
	xmu       sync.Mutex
	cancelled []int64
	fail      error
}

func (g *pixCancelFake) CancelPayment(_ context.Context, id int64) error {
	g.xmu.Lock()
	g.cancelled = append(g.cancelled, id)
	fail := g.fail
	g.xmu.Unlock()
	if fail != nil {
		return fail
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	p := g.payments[id]
	if p.Status != "pending" {
		return errors.New("mercadopago cancelar: HTTP 400") // o Mercado Pago não cancela aprovado
	}
	p.Status = "cancelled"
	g.payments[id] = p
	return nil
}

func (g *pixCancelFake) tried() []int64 {
	g.xmu.Lock()
	defer g.xmu.Unlock()
	return slices.Clone(g.cancelled)
}

// pixDesk é o 117 pronto: pedido antigo com envio do cartão sem resposta e um pedido novo
// do mesmo comprador no Pix, ainda pendente.
func pixDesk(t *testing.T) (*cardDesk, *pixCancelFake, orders.Order, orders.Order) {
	t.Helper()
	d := newCardDesk(t)
	px := &pixCancelFake{cardGatewayFake: d.gw}
	d.f.s.Checkout.Gateway = px
	openUnanswered(t, d, "approved")
	old := keptStatus(t, d, d.id)
	pix := keptStatus(t, d, sameBuyer(t, d, "pix"))
	return d, px, old, pix
}

// qr é o Pix gerado na página do Mercado Pago e ainda não pago.
func qr(o orders.Order, id int64) mercadopago.Payment {
	p := pixPayment(o, id)
	p.Status, p.StatusDetail = "pending", "pending_waiting_transfer"
	return p
}

func paymentStatus(d *cardDesk, id int64) string {
	d.gw.mu.Lock()
	defer d.gw.mu.Unlock()
	return d.gw.payments[id].Status
}

func TestCancelledOrderCancelsItsPendingPix(t *testing.T) {
	d, px, old, pix := pixDesk(t)
	d.put(qr(pix, 5001))
	d.index()
	approveLate(t, d, old)
	n := wantKept(t, d, pix.ID, "novo no Pix", orders.StatusCancelled)
	if got := px.tried(); !slices.Equal(got, []int64{5001}) {
		t.Fatalf("cancelados %v", got)
	}
	if s := paymentStatus(d, 5001); s != "cancelled" {
		t.Fatalf("Pix no Mercado Pago: %s", s)
	}
	if !strings.Contains(n.Notes, "Pix 5001 cancelado no Mercado Pago") {
		t.Fatalf("notas %q", n.Notes)
	}
	wantKept(t, d, old.ID, "antigo", orders.StatusPaid)
}

// O aviso do Pix pendente já tinha chegado e a busca falha: cancela o que conhece.
func TestCancelledOrderCancelsKnownPixWhenSearchFails(t *testing.T) {
	d, px, old, pix := pixDesk(t)
	p := qr(pix, 5002)
	d.put(p)
	if err := d.f.s.applyPayment(context.Background(), p); err != nil {
		t.Fatal(err)
	}
	wantKept(t, d, pix.ID, "Pix pendente", orders.StatusPending)
	d.searchFails()
	approveLate(t, d, old)
	n := wantKept(t, d, pix.ID, "novo no Pix", orders.StatusCancelled)
	if got := px.tried(); !slices.Equal(got, []int64{5002}) {
		t.Fatalf("cancelados %v", got)
	}
	if !strings.Contains(n.Notes, "Pix não conferido no Mercado Pago") || !strings.Contains(n.Notes, "Pix 5002 cancelado") {
		t.Fatalf("notas %q", n.Notes)
	}
}

func TestPixCancelErrorKeepsOrderCancelledWithNote(t *testing.T) {
	d, px, old, pix := pixDesk(t)
	px.fail = errors.New("HTTP 500")
	d.put(qr(pix, 5003))
	d.index()
	approveLate(t, d, old)
	n := wantKept(t, d, pix.ID, "novo no Pix", orders.StatusCancelled)
	// Uma tentativa só, sem laço.
	if got := px.tried(); !slices.Equal(got, []int64{5003}) {
		t.Fatalf("tentativas %v", got)
	}
	if !strings.Contains(n.Notes, "Pix 5003 não cancelado no Mercado Pago (HTTP 500)") || n.ReplacedBy != old.Number {
		t.Fatalf("notas %q", n.Notes)
	}
	if s := paymentStatus(d, 5003); s != "pending" {
		t.Fatalf("Pix no Mercado Pago: %s", s)
	}
	// A reserva voltou mesmo assim: outro comprador leva a unidade.
	if rec := d.f.do(t, http.MethodPost, "/api/orders", otherBuyerBody(validOrderBody(1, 25000)), storefrontHeaders()); rec.Code != http.StatusOK {
		t.Fatalf("reserva: %d %s", rec.Code, rec.Body.String())
	}
}

// Pix já aprovado (aviso ainda não chegou) e cartão pendente do mesmo pedido não mudam.
func TestPixCancelLeavesApprovedAndCardPaymentsAlone(t *testing.T) {
	d, px, old, pix := pixDesk(t)
	paid := pixPayment(pix, 5004)
	card := qr(pix, 5005)
	card.Method, card.Type = "master", "credit_card"
	d.put(paid)
	d.put(card)
	d.put(qr(pix, 5006))
	d.index()
	approveLate(t, d, old)
	wantKept(t, d, pix.ID, "novo", orders.StatusCancelled)
	if got := px.tried(); !slices.Equal(got, []int64{5006}) {
		t.Fatalf("cancelados %v", got)
	}
	if paymentStatus(d, 5004) != "approved" || paymentStatus(d, 5005) != "pending" {
		t.Fatal("mexeu em pagamento aprovado ou cartão")
	}
	// O aviso do Pix aprovado chega depois: o cancelado fica em Problemas (G909).
	if err := d.f.s.applyPayment(context.Background(), paid); err != nil {
		t.Fatal(err)
	}
	if late := wantKept(t, d, pix.ID, "Pix pago depois", orders.StatusCancelled); !strings.Contains(late.Notes, "pago depois de cancelado: pagamento duplicado 5004") {
		t.Fatalf("notas %q", late.Notes)
	}
}

// Pedido pago, ou que voltou a ser pago antes do cancelamento no Mercado Pago, não mexe.
func TestPixCancelLeavesPaidOrderAlone(t *testing.T) {
	d, px, _, pix := pixDesk(t)
	d.put(qr(pix, 5007))
	d.index()
	if err := d.f.s.applyPayment(context.Background(), pixPayment(pix, 5008)); err != nil {
		t.Fatal(err)
	}
	d.f.s.cancelPix(context.Background(), wantKept(t, d, pix.ID, "pago", orders.StatusPaid))
	if got := px.tried(); len(got) != 0 {
		t.Fatalf("cancelou em pedido pago: %v", got)
	}
}

// sitePixCancelFake junta o cancelamento do 120 e o Pix gerado no próprio site (#170).
type sitePixCancelFake struct {
	*pixCancelFake
	pix *pixGatewayFake
}

func (g sitePixCancelFake) CreatePixPayment(ctx context.Context, in mercadopago.PixPaymentInput) (mercadopago.PixPayment, error) {
	return g.pix.CreatePixPayment(ctx, in)
}

// Pix gerado no próprio site (#170), sem aviso e com a busca do Mercado Pago fora: o #170
// já guarda o Pix como tentativa pendente do pedido, e o 120 cancela por ela.
func TestCancelledOrderCancelsSitePixNotYetSearchable(t *testing.T) {
	d := newCardDesk(t)
	px := &pixCancelFake{cardGatewayFake: d.gw}
	d.f.s.Checkout.Gateway = sitePixCancelFake{pixCancelFake: px, pix: &pixGatewayFake{fakeGateway: d.gw.fakeGateway}}
	d.f.s.Checkout.PixInSite = true
	openUnanswered(t, d, "approved")
	old := keptStatus(t, d, d.id)
	body := validOrderBody(1, 25000)
	body["paymentMethod"] = "pix"
	body["deviceId"] = "armor.device"
	pix := keptStatus(t, d, createCardOrder(t, d.f, body).ID)
	if pix.MP.Pix == nil || pix.MP.Pix.PaymentID == 0 {
		t.Fatal("pedido novo sem o Pix do site")
	}
	d.searchFails() // a busca ainda não acha o Pix recém-gerado
	approveLate(t, d, old)
	n := wantKept(t, d, pix.ID, "novo no Pix do site", orders.StatusCancelled)
	if got := px.tried(); !slices.Equal(got, []int64{pix.MP.Pix.PaymentID}) {
		t.Fatalf("cancelados %v, quer %d", got, pix.MP.Pix.PaymentID)
	}
	if s := paymentStatus(d, pix.MP.Pix.PaymentID); s != "cancelled" {
		t.Fatalf("Pix no Mercado Pago: %s", s)
	}
	if !strings.Contains(n.Notes, "cancelado no Mercado Pago") {
		t.Fatalf("notas %q", n.Notes)
	}
	wantKept(t, d, old.ID, "antigo", orders.StatusPaid)
}
