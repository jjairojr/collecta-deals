package api

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/trades"
)

// Lote 117: quando o pedido com envio do site em aberto é pago, os pedidos pendentes que o
// mesmo comprador fez depois são cancelados na mesma trava, soltando a reserva.

// moreStock põe mais 5 unidades à venda, para caber mais de um pedido novo.
func moreStock(t *testing.T, f *checkoutFixture) {
	t.Helper()
	tr, err := f.store.Add(trades.Trade{Number: "OP16-080", Name: "Teach", Set: "OP16", Qty: 5, BuyBRL: 100, BuyDate: "2026-10-01", Status: "holding"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.store.SetListings(map[string]trades.Listing{tr.ID: {AskBRL: 250, Listed: true}}); err != nil {
		t.Fatal(err)
	}
}

func approveLate(t *testing.T, d *cardDesk, charged orders.Order) {
	t.Helper()
	for _, p := range d.gw.payments {
		if p.ExternalReference == charged.ID && charged.MP.SiteCardOpen != nil && p.SiteKey == charged.MP.SiteCardOpen.Key {
			p.Status = "approved"
			if err := d.f.s.applyPayment(context.Background(), p); err != nil {
				t.Fatal(err)
			}
			// O cancelamento do Pix dos pedidos trocados roda em segundo plano (G377).
			d.f.s.pixCancels.Wait()
			return
		}
	}
	t.Fatal("cobrança não achada")
}

func otherBuyerBody(b map[string]interface{}) map[string]interface{} {
	b["buyer"] = map[string]string{"name": "Outra Pessoa", "email": "outra@example.com", "phone": "(11) 98888-7777", "cpf": "111.444.777-35"}
	return b
}

func TestPaidOldOrderCancelsNewerCardOrder(t *testing.T) {
	d := newCardDesk(t)
	openUnanswered(t, d, "approved")
	old := keptStatus(t, d, d.id)
	fresh := sameBuyer(t, d, "card")
	approveLate(t, d, old)
	wantKept(t, d, d.id, "antigo", orders.StatusPaid)
	n := wantKept(t, d, fresh, "novo no cartão", orders.StatusCancelled)
	if n.ReplacedBy != old.Number {
		t.Fatalf("substituído por %d", n.ReplacedBy)
	}
	// A reserva do novo voltou: outro comprador leva a última unidade.
	body := otherBuyerBody(validOrderBody(1, 25000))
	if rec := d.f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders()); rec.Code != http.StatusOK {
		t.Fatalf("reserva não voltou: %d %s", rec.Code, rec.Body.String())
	}
	// O cartão do pedido cancelado não cobra mais.
	e := &cardDesk{f: d.f, gw: d.gw, id: fresh}
	before := len(d.gw.inputs)
	e.answers("approved", false)
	e.want(t, "cartão do cancelado", e.touch(t), http.StatusConflict, "pedido_encerrado", before)
}

func TestPaidOldOrderCancelsNewerUnpaidPix(t *testing.T) {
	d := newCardDesk(t)
	openUnanswered(t, d, "approved")
	old := keptStatus(t, d, d.id)
	pix := sameBuyer(t, d, "pix")
	approveLate(t, d, old)
	p := wantKept(t, d, pix, "Pix não pago", orders.StatusCancelled)
	var view struct {
		Status     orders.Status `json:"status"`
		ReplacedBy int           `json:"replacedBy"`
	}
	rec := d.f.do(t, http.MethodGet, "/api/orders/"+pix, nil, storefrontHeaders())
	if err := json.Unmarshal(rec.Body.Bytes(), &view); err != nil || view.Status != orders.StatusCancelled || view.ReplacedBy != old.Number {
		t.Fatalf("página do Pix: %v %s", err, rec.Body.String())
	}
	// G909 (CEO, 21/12): Pix pago depois do cancelamento fica cancelado, em Problemas, e
	// a loja decide entre enviar e estornar.
	if err := d.f.s.applyPayment(context.Background(), pixPayment(p, 777)); err != nil {
		t.Fatal(err)
	}
	late := wantKept(t, d, pix, "Pix pago depois do cancelamento", orders.StatusCancelled)
	if !strings.Contains(late.Notes, "pago depois de cancelado: pagamento duplicado 777") {
		t.Fatalf("notas %q", late.Notes)
	}
}

func TestPaidOldOrderLeavesPaidNewerAlone(t *testing.T) {
	d := newCardDesk(t)
	openUnanswered(t, d, "approved")
	old := keptStatus(t, d, d.id)
	pix := sameBuyer(t, d, "pix")
	p := keptStatus(t, d, pix)
	if err := d.f.s.applyPayment(context.Background(), pixPayment(p, 778)); err != nil {
		t.Fatal(err)
	}
	wantKept(t, d, pix, "novo já pago", orders.StatusPaid)
	approveLate(t, d, old)
	wantKept(t, d, d.id, "antigo", orders.StatusPaid)
	wantKept(t, d, pix, "novo pago não muda", orders.StatusPaid)
}

func TestPaidOldOrderWithTwoNewerOrders(t *testing.T) {
	d := newCardDesk(t)
	moreStock(t, d.f)
	openUnanswered(t, d, "approved")
	old := keptStatus(t, d, d.id)
	// O primeiro novo também tem envio sem resposta: não é cancelado.
	first := &cardDesk{f: d.f, gw: d.gw, id: sameBuyer(t, d, "card")}
	openUnanswered(t, first, "approved")
	second := sameBuyer(t, d, "pix")
	wantKept(t, d, first.id, "primeiro novo, com envio aberto", orders.StatusPending)
	approveLate(t, d, old)
	wantKept(t, d, first.id, "primeiro novo, com outro envio aberto", orders.StatusPending)
	wantKept(t, d, second, "segundo novo", orders.StatusCancelled)
}

func TestPaidOldOrderLeavesOtherBuyersAndOlderOrdersAlone(t *testing.T) {
	d := newCardDesk(t)
	moreStock(t, d.f)
	before := createCardOrder(t, d.f, otherBuyerBody(validOrderBody(1, 25000))).ID // outro comprador, antes
	openUnanswered(t, d, "approved")
	old := keptStatus(t, d, d.id)
	other := createCardOrder(t, d.f, otherBuyerBody(validOrderBody(1, 25000))).ID // cancela o "before", do mesmo outro comprador
	approveLate(t, d, old)
	wantKept(t, d, other, "outro comprador", orders.StatusPending)
	wantKept(t, d, before, "outro comprador, antes", orders.StatusCancelled)
	if o := keptStatus(t, d, before); o.ReplacedBy != 0 {
		t.Fatal("marcou pedido de outro comprador")
	}
}

// Aviso em qualquer aparelho: a criação do pedido devolve o número do pedido aberto.
func TestCreateTellsTheOpenOrderOfTheSameBuyer(t *testing.T) {
	d := newCardDesk(t)
	moreStock(t, d.f)
	open := func(rec map[string]any) any { return rec["openOrder"] }
	create := func(body map[string]interface{}) map[string]any {
		rec := d.f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
		var out map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusOK {
			t.Fatalf("create: %d %s", rec.Code, rec.Body.String())
		}
		return out
	}
	if got := open(create(otherBuyerBody(validOrderBody(1, 25000)))); got != nil {
		t.Fatalf("sem pedido aberto: %v", got)
	}
	openUnanswered(t, d, "approved")
	old := keptStatus(t, d, d.id)
	if got := open(create(validOrderBody(1, 25000))); got != float64(old.Number) {
		t.Fatalf("mesmo comprador: %v", got)
	}
	if got := open(create(otherBuyerBody(validOrderBody(1, 25000)))); got != nil {
		t.Fatalf("outro comprador vê o pedido aberto: %v", got)
	}
	approveLate(t, d, old)
	if got := open(create(validOrderBody(1, 25000))); got != nil {
		t.Fatalf("depois de pago: %v", got)
	}
}

// cardPixGateway junta o cartão e o Pix do site no mesmo Mercado Pago falso.
type cardPixGateway struct {
	*cardGatewayFake
	pix *pixGatewayFake
}

func (g cardPixGateway) CreatePixPayment(ctx context.Context, in mercadopago.PixPaymentInput) (mercadopago.PixPayment, error) {
	return g.pix.CreatePixPayment(ctx, in)
}

// O Pix repetido (o #170 devolve o mesmo pedido) também traz o aviso do pedido aberto,
// para o checkout do outro aparelho avisar.
func TestReusedPixTellsTheOpenOrder(t *testing.T) {
	d := newCardDesk(t)
	moreStock(t, d.f)
	openUnanswered(t, d, "approved")
	old := keptStatus(t, d, d.id)
	d.f.s.Checkout.Gateway = cardPixGateway{cardGatewayFake: d.gw, pix: &pixGatewayFake{fakeGateway: d.gw.fakeGateway}}
	d.f.s.Checkout.PixInSite = true
	create := func() map[string]any {
		rec := d.f.do(t, http.MethodPost, "/api/orders", pixOrderBody(), storefrontHeaders())
		var out map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusOK {
			t.Fatalf("create: %d %s", rec.Code, rec.Body.String())
		}
		return out
	}
	first, again := create(), create()
	if again["id"] != first["id"] {
		t.Fatalf("o Pix repetido criou outro pedido: %v e %v", first["id"], again["id"])
	}
	for name, rec := range map[string]map[string]any{"primeiro": first, "repetido": again} {
		if got := rec["openOrder"]; got != float64(old.Number) {
			t.Fatalf("%s: openOrder = %v, quer %d", name, got, old.Number)
		}
	}
	if got := keptStatus(t, d, d.id).Status; got != orders.StatusPending {
		t.Fatalf("pedido aberto virou %s", got)
	}
}

// pixPayment é o Pix do pedido o, aprovado, como o aviso do Mercado Pago traz.
func pixPayment(o orders.Order, id int64) mercadopago.Payment {
	return mercadopago.Payment{ID: id, Status: "approved", ExternalReference: o.ID, AmountBRL: o.Totals.TotalBRL, Method: "pix", Type: "bank_transfer"}
}
