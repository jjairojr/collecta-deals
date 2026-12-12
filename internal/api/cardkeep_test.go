package api

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// Lote 115: o pedido novo do mesmo comprador cancela o anterior, menos quando o anterior
// tem um envio de cartão do site em aberto. Esse ainda pode ser aprovado, e precisa
// continuar valendo (com o estoque reservado) até a resposta.

// keptStatus é o status do pedido id agora.
func keptStatus(t *testing.T, d *cardDesk, id string) orders.Order {
	t.Helper()
	o, err := d.f.s.Checkout.Orders.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	return o
}

func wantKept(t *testing.T, d *cardDesk, id, what string, want orders.Status) orders.Order {
	t.Helper()
	o := keptStatus(t, d, id)
	if got := orders.EffectiveStatus(o, time.Now()); got != want {
		t.Fatalf("%s: %s (esperado %s), notas %q", what, got, want, o.Notes)
	}
	return o
}

// openUnanswered deixa o pedido de d com um envio cobrado e sem resposta.
func openUnanswered(t *testing.T, d *cardDesk, status string) mercadopago.Payment {
	t.Helper()
	d.answers(status, true)
	before := len(d.gw.inputs)
	rec := d.touch(t)
	d.want(t, "sem resposta", rec, http.StatusBadGateway, mayHave, before+1)
	o := wantKept(t, d, d.id, "envio sem resposta", orders.StatusPending)
	if o.MP.SiteCardOpen == nil {
		t.Fatal("sem envio em aberto")
	}
	for _, p := range d.gw.payments {
		if p.ExternalReference == d.id && p.SiteKey == o.MP.SiteCardOpen.Key {
			return p
		}
	}
	t.Fatal("cobrança não achada")
	return mercadopago.Payment{}
}

// sameBuyer faz outro pedido do mesmo comprador, com 1 unidade.
func sameBuyer(t *testing.T, d *cardDesk, method string) string {
	t.Helper()
	body := cardOrderBody()
	body["lines"] = []map[string]interface{}{{"sku": teachSKU, "qty": 1, "unitCents": 25000, "cardCents": 27500}}
	if method == "pix" {
		body = validOrderBody(1, 25000)
	}
	return createCardOrder(t, d.f, body).ID
}

func TestNewOrderKeepsOldOneWithOpenCardThenLateApproval(t *testing.T) {
	d := newCardDesk(t) // 2 de 3 unidades, no cartão
	charged := openUnanswered(t, d, "approved")
	fresh := sameBuyer(t, d, "card")
	wantKept(t, d, d.id, "pedido antigo com cartão em aberto", orders.StatusPending)
	wantKept(t, d, fresh, "pedido novo", orders.StatusPending)

	if err := d.f.s.applyPayment(context.Background(), charged); err != nil {
		t.Fatal(err)
	}
	old := wantKept(t, d, d.id, "aprovação atrasada", orders.StatusPaid)
	if strings.Contains(old.Notes, "substituído") {
		t.Fatalf("antigo marcado como substituído: %q", old.Notes)
	}
	// O estoque do antigo estava reservado: ninguém fica sem.
	if n := len(d.f.soldTrades(t)); n == 0 {
		t.Fatal("não vendeu")
	}
	// Lote 117: o novo, feito enquanto o antigo esperava, é cancelado.
	if n := wantKept(t, d, fresh, "novo depois da aprovação do antigo", orders.StatusCancelled); n.ReplacedBy != old.Number {
		t.Fatalf("substituído por %d", n.ReplacedBy)
	}
}

func TestNewOrderKeepsOldOneWithOpenCardThenLateRefusal(t *testing.T) {
	d := newCardDesk(t)
	charged := openUnanswered(t, d, "rejected")
	fresh := sameBuyer(t, d, "card")
	wantKept(t, d, d.id, "pedido antigo com cartão em aberto", orders.StatusPending)

	if err := d.f.s.applyPayment(context.Background(), charged); err != nil {
		t.Fatal(err)
	}
	old := wantKept(t, d, d.id, "recusa atrasada", orders.StatusFailed)
	if old.MP.SiteCardOpen != nil {
		t.Fatalf("envio segue em aberto: %+v", old.MP.SiteCardOpen)
	}
	wantKept(t, d, fresh, "novo depois da recusa do antigo", orders.StatusPending)
	// Sem envio em aberto, o próximo pedido do mesmo comprador cancela o recusado, como antes.
	third := sameBuyer(t, d, "card")
	wantKept(t, d, d.id, "recusado sem envio aberto", orders.StatusCancelled)
	wantKept(t, d, fresh, "pendente sem envio aberto", orders.StatusCancelled)
	wantKept(t, d, third, "terceiro", orders.StatusPending)
}

func TestNewPixOrderKeepsOldOneWithOpenCard(t *testing.T) {
	d := newCardDesk(t)
	charged := openUnanswered(t, d, "approved")
	pix := sameBuyer(t, d, "pix")
	wantKept(t, d, d.id, "cartão em aberto, pedido novo no Pix", orders.StatusPending)
	wantKept(t, d, pix, "pedido no Pix", orders.StatusPending)
	if err := d.f.s.applyPayment(context.Background(), charged); err != nil {
		t.Fatal(err)
	}
	wantKept(t, d, d.id, "aprovação atrasada", orders.StatusPaid)
	wantKept(t, d, pix, "Pix depois da aprovação do cartão (lote 117)", orders.StatusCancelled)
}

// Sem envio em aberto, nada muda: o pedido novo cancela o anterior, pendente ou recusado.
func TestNewOrderStillCancelsOldOneWithoutOpenCard(t *testing.T) {
	d := newCardDesk(t)
	fresh := sameBuyer(t, d, "card")
	wantKept(t, d, d.id, "pendente sem envio", orders.StatusCancelled)

	e := &cardDesk{f: d.f, gw: d.gw, id: fresh}
	e.answers("rejected", false)
	e.touch(t)
	wantKept(t, e, fresh, "recusado", orders.StatusFailed)
	sameBuyer(t, e, "pix")
	wantKept(t, e, fresh, "recusado sem envio", orders.StatusCancelled)
}

// Escolha que o comprador vê: o pedido com cartão em aberto segue reservando, então um
// pedido novo das mesmas unidades acha só o que sobrou.
func TestNewOrderSeesStockHeldByOpenCard(t *testing.T) {
	d := newCardDesk(t) // reserva 2 de 3
	openUnanswered(t, d, "approved")
	rec := d.f.do(t, http.MethodPost, "/api/orders", cardOrderBody(), storefrontHeaders()) // quer 2 de novo
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "out_of_stock") {
		t.Fatalf("pedido novo das mesmas unidades: %d %s", rec.Code, rec.Body.String())
	}
	wantKept(t, d, d.id, "antigo", orders.StatusPending)
}
