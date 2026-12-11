package api

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"opdeals/internal/kits"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/promos"
	"opdeals/internal/trades"
)

// Lote 110: depois de uma recusa o pedido não reserva mais nada. Um toque novo no cartão
// só cobra se o estoque ainda estiver lá, conferido na mesma trava que registra o envio.

const (
	soldOut    = `"error":"esgotado"`
	notCharged = `"mayHaveCharged":false`
)

// otherBuyer troca o comprador do corpo do pedido, para o pedido novo não cancelar o primeiro.
func otherBuyer(b map[string]interface{}) map[string]interface{} {
	b["buyer"] = map[string]string{"name": "Outra Pessoa", "email": "outra@example.com", "phone": "(11) 98888-7777", "cpf": "111.444.777-35"}
	return b
}

// deskFor abre outro pedido no mesmo Mercado Pago falso.
func (d *cardDesk) deskFor(t *testing.T, body map[string]interface{}) *cardDesk {
	t.Helper()
	return &cardDesk{f: d.f, gw: d.gw, id: createCardOrder(t, d.f, body).ID}
}

// refuse faz o banco recusar um toque, e o pedido fica recusado sem reservar nada.
func (d *cardDesk) refuse(t *testing.T) {
	t.Helper()
	d.answers("rejected", false)
	d.touch(t)
	if o := d.order(t); o.Status != orders.StatusFailed || o.MP.SiteCardOpen != nil {
		t.Fatalf("depois da recusa: %s, envio aberto %v", o.Status, o.MP.SiteCardOpen)
	}
}

func (d *cardDesk) wantStatus(t *testing.T, want orders.Status) orders.Order {
	t.Helper()
	o := d.order(t)
	if got := orders.EffectiveStatus(o, time.Now()); got != want {
		t.Fatalf("pedido %s, esperado %s", got, want)
	}
	return o
}

func TestCardAfterRefusalItemSoldToOtherDoesNotCharge(t *testing.T) {
	d := newCardDesk(t) // 2 de 3 unidades
	d.refuse(t)
	other := d.deskFor(t, otherBuyer(cardOrderBody())) // a recusa soltou: o outro pega 2
	d.answers("approved", false)
	rec := d.touch(t)
	d.want(t, "esgotado", rec, http.StatusConflict, soldOut, 1)
	if !strings.Contains(rec.Body.String(), notCharged) {
		t.Fatalf("não diz que não cobrou: %s", rec.Body.String())
	}
	o := d.wantStatus(t, orders.StatusFailed)
	if o.MP.SiteCardTries != 1 || o.MP.SiteCardOpen != nil || len(o.MP.SiteCardKeys) != 1 {
		t.Fatalf("gastou tentativa ou marcou envio: %d %v %v", o.MP.SiteCardTries, o.MP.SiteCardOpen, o.MP.SiteCardKeys)
	}
	other.wantStatus(t, orders.StatusPending)
	if len(d.f.soldTrades(t)) != 0 {
		t.Fatal("vendeu estoque")
	}
}

func TestCardAfterRefusalStillInStockChargesOnce(t *testing.T) {
	d := newCardDesk(t)
	d.refuse(t)
	d.answers("approved", false)
	d.want(t, "ainda tem", d.touch(t), http.StatusOK, approved, 2)
	o := d.wantStatus(t, orders.StatusPaid)
	if o.MP.SiteCardTries != 2 {
		t.Fatalf("tentativas %d", o.MP.SiteCardTries)
	}
	if got := soldUnits(d.f.soldTrades(t)); got != 2 {
		t.Fatalf("vendidas %d", got)
	}
}

func soldUnits(sold []trades.Trade) int {
	n := 0
	for _, tr := range sold {
		n += tr.Qty
	}
	return n
}

func TestCardRefusedTwiceThenApproved(t *testing.T) {
	d := newCardDesk(t)
	d.refuse(t)
	d.answers("rejected", false)
	d.touch(t)
	d.wantStatus(t, orders.StatusFailed) // a segunda recusa solta de novo
	other := d.deskFor(t, otherBuyer(cardOrderBody()))
	if _, err := d.f.s.Checkout.Orders.Update(other.id, func(o *orders.Order) { o.Status = orders.StatusCancelled }); err != nil {
		t.Fatal(err)
	}
	d.answers("approved", false)
	d.want(t, "terceira", d.touch(t), http.StatusOK, approved, 3)
	d.wantStatus(t, orders.StatusPaid)
}

func TestCardTwoRefusedOrdersRaceForTheSameUnits(t *testing.T) {
	a := newCardDesk(t)
	a.refuse(t)
	b := a.deskFor(t, otherBuyer(cardOrderBody()))
	b.refuse(t)
	// Os dois recusados querem 2 das 3 unidades: só um pode passar. Em análise, o que
	// passa fica pendente, reservando; a busca vazia não segura o próximo toque.
	a.answers("in_process", false)
	for round := range 20 {
		// Os envios da rodada anterior foram recusados.
		a.gw.mu.Lock()
		for id, p := range a.gw.payments {
			p.Status = "rejected"
			a.gw.payments[id] = p
		}
		a.gw.mu.Unlock()
		for _, d := range []*cardDesk{a, b} {
			if _, err := d.f.s.Checkout.Orders.Update(d.id, func(o *orders.Order) {
				o.Status, o.MP.Status, o.MP.SiteCardTries, o.MP.SiteCardOpen = orders.StatusFailed, "rejected", 1, nil
			}); err != nil {
				t.Fatal(err)
			}
		}
		before := len(a.gw.inputs)
		recs := make([]string, 2)
		var wg sync.WaitGroup
		for i, d := range []*cardDesk{a, b} {
			wg.Go(func() { recs[i] = d.touch(t).Body.String() })
		}
		wg.Wait()
		charged, refusedNow := len(a.gw.inputs)-before, 0
		for _, body := range recs {
			if strings.Contains(body, soldOut) {
				refusedNow++
			}
		}
		if charged != 1 || refusedNow != 1 {
			t.Fatalf("rodada %d: %d cobranças, %d esgotados: %q", round, charged, refusedNow, recs)
		}
	}
}

// kitCard é a linha de kit com o preço do cartão que o servidor pede.
func kitCard(t *testing.T, k *kitFixture, sku string, qty int) map[string]interface{} {
	t.Helper()
	line := map[string]interface{}{"sku": sku, "qty": qty, "unitCents": 8000, "cardCents": 1}
	body := kitOrderBody(0, line)
	body["paymentMethod"] = "card"
	rec := k.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
	var out struct {
		Lines []lineProblem `json:"lines"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || len(out.Lines) != 1 {
		t.Fatalf("preço do kit: %d %s", rec.Code, rec.Body.String())
	}
	line["unitCents"], line["cardCents"] = out.Lines[0].UnitCents, out.Lines[0].CardCents
	return line
}

func TestCardAfterRefusalKitCountsUnits(t *testing.T) {
	k := kitServer(t) // 10 pacotes; o kit leva 3
	gw := &cardGatewayFake{fakeGateway: k.gw}
	k.s.Checkout.Gateway, k.s.Checkout.CardInSite, k.s.Checkout.CardPublicKey = gw, true, "APP_USR-pub"
	two := kitCard(t, k, k.kit3.SKU, 2)
	body := kitOrderBody(0, two)
	body["paymentMethod"] = "card"
	a := &cardDesk{f: k.checkoutFixture, gw: gw, id: createCardOrder(t, k.checkoutFixture, body).ID}
	a.refuse(t)
	// Outro leva 2 kits (6 pacotes): sobram 4, e o pedido recusado quer 6.
	other := kitOrderBody(1, two)
	other["paymentMethod"] = "card"
	b := a.deskFor(t, other)
	a.want(t, "kit", a.touch(t), http.StatusConflict, soldOut, 1)
	a.wantStatus(t, orders.StatusFailed)
	// O outro desiste: os 6 voltam e o kit cobra.
	if _, err := a.f.s.Checkout.Orders.Update(b.id, func(o *orders.Order) { o.Status = orders.StatusCancelled }); err != nil {
		t.Fatal(err)
	}
	a.answers("approved", false)
	a.want(t, "kit de volta", a.touch(t), http.StatusOK, approved, 2)
	a.wantStatus(t, orders.StatusPaid)
}

// CEO, caso 1: recusado e com o prazo vencido continua barrado e não volta para pendente.
func TestCardRefusedPastDeadlineStaysClosed(t *testing.T) {
	d := newCardDesk(t)
	d.refuse(t)
	if _, err := d.f.s.Checkout.Orders.Update(d.id, func(o *orders.Order) { o.ExpiresAt = time.Now().Add(-time.Minute) }); err != nil {
		t.Fatal(err)
	}
	d.answers("approved", false)
	d.want(t, "vencido", d.touch(t), http.StatusConflict, "pedido_encerrado", 1)
	d.wantStatus(t, orders.StatusFailed)
}

// CEO, caso 3: erro ao ler o estoque não cobra e diz que não cobrou.
func TestCardStockUnreadableDoesNotCharge(t *testing.T) {
	d := newCardDesk(t)
	d.refuse(t)
	broken := filepath.Join(t.TempDir(), "kits.json")
	if err := os.WriteFile(broken, []byte("{quebrado"), 0o644); err != nil {
		t.Fatal(err)
	}
	d.f.s.Kits = kits.NewStore(broken)
	d.answers("approved", false)
	rec := d.touch(t)
	d.want(t, "estoque ilegível", rec, http.StatusServiceUnavailable, "estoque_indisponivel", 1)
	if !strings.Contains(rec.Body.String(), notCharged) {
		t.Fatalf("não diz que não cobrou: %s", rec.Body.String())
	}
	o := d.wantStatus(t, orders.StatusFailed)
	if o.MP.SiteCardTries != 1 || o.MP.SiteCardOpen != nil {
		t.Fatalf("gastou tentativa ou marcou envio: %d %v", o.MP.SiteCardTries, o.MP.SiteCardOpen)
	}
}

func TestCardAfterRefusalCouponsReleasedDoesNotCharge(t *testing.T) {
	d := newCardDesk(t)
	d.refuse(t)
	if _, err := d.f.s.Checkout.Orders.Update(d.id, func(o *orders.Order) {
		o.Coupons = []orders.Coupon{{ID: "c1", Code: "C1", ValueBRL: 10}}
		o.CouponsReleasedAt = time.Now()
	}); err != nil {
		t.Fatal(err)
	}
	d.want(t, "cupom liberado", d.touch(t), http.StatusConflict, "pedido_encerrado", 1)
	d.wantStatus(t, orders.StatusFailed)
}

func TestCardAfterRefusalStorePromoUsedUpDoesNotCharge(t *testing.T) {
	d := &cardDesk{}
	f, gw := cardServer(t, true, "APP_USR-pub")
	d.f, d.gw = f, gw
	f.addPromo(t, promos.Promo{Code: "UMA", Kind: promos.KindPercent, PercentBps: 1000, Active: true, MaxUses: 1})
	body := cardOrderBody()
	body["lines"] = []map[string]interface{}{{"sku": teachSKU, "qty": 1, "unitCents": 25000, "cardCents": 28750}}
	body["collectaUserId"], body["promoCode"] = "u1", "UMA"
	d.id = createCardOrder(t, f, body).ID
	d.refuse(t)
	// Recusado não conta como uso: outra pessoa pega o último.
	other := otherBuyer(cardOrderBody())
	other["lines"] = body["lines"]
	other["collectaUserId"], other["promoCode"] = "u2", "UMA"
	d.deskFor(t, other)
	d.want(t, "cupom da loja", d.touch(t), http.StatusConflict, "cupom_esgotado", 1)
	d.wantStatus(t, orders.StatusFailed)
}

// CEO, caso 2: recusa, volta para pendente com um envio sem resposta, e o mesmo comprador
// faz pedido novo. O pedido novo cancela o anterior; a aprovação que chega depois ainda é
// aplicada no cancelado. Este teste registra o que acontece hoje (relatado, lote à parte).
func TestCardApprovalAfterNewOrderCancelledTheOldOne(t *testing.T) {
	d := newCardDesk(t)
	d.refuse(t)
	d.answers("approved", true) // cobra, mas a resposta se perde
	d.want(t, "sem resposta", d.touch(t), http.StatusBadGateway, mayHave, 2)
	d.wantStatus(t, orders.StatusPending)
	fresh := d.deskFor(t, cardOrderBody()) // mesmo comprador
	d.wantStatus(t, orders.StatusCancelled)
	fresh.wantStatus(t, orders.StatusPending)

	var charged mercadopago.Payment
	for _, p := range d.gw.payments {
		if p.ExternalReference == d.id && p.Status == "approved" {
			charged = p
		}
	}
	if charged.ID == 0 {
		t.Fatal("cobrança não achada")
	}
	if err := d.f.s.applyPayment(context.Background(), charged); err != nil {
		t.Fatal(err)
	}
	old := d.wantStatus(t, orders.StatusPaid)
	if old.MP.PaymentID != charged.ID {
		t.Fatalf("pagamento %d", old.MP.PaymentID)
	}
	// O pedido novo segue pendente, reservando 2 das 3 unidades, com só 1 sobrando:
	// se a pessoa pagar o novo também, ele fica sem estoque.
	fresh.wantStatus(t, orders.StatusPending)
	t.Logf("hoje: o antigo cancelado fica pago com a aprovação atrasada e o novo segue aberto (%d vendidas)", len(d.f.soldTrades(t)))
}

// Com a reserva de volta, uma recusa velha (aviso repetido do primeiro envio) não solta o
// estoque enquanto o envio novo ainda pode cobrar.
func TestCardOldRefusalDoesNotReleaseTheNewSend(t *testing.T) {
	d := newCardDesk(t)
	d.refuse(t)
	first := d.order(t).MP.Attempts[0].PaymentID
	d.answers("in_process", false)
	d.touch(t)
	open := d.wantStatus(t, orders.StatusPending).MP.SiteCardOpen
	if open == nil || open.PaymentID == 0 {
		t.Fatalf("envio em aberto %+v", open)
	}
	old := mercadopago.Payment{ID: first, Status: "rejected", ExternalReference: d.id, SiteKey: d.order(t).MP.SiteCardKeys[0]}
	if err := d.f.s.applyPayment(context.Background(), old); err != nil {
		t.Fatal(err)
	}
	d.wantStatus(t, orders.StatusPending)
	rec := d.f.do(t, http.MethodPost, "/api/orders", otherBuyer(cardOrderBody()), storefrontHeaders())
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "out_of_stock") {
		t.Fatalf("outro comprador levou a reserva: %d %s", rec.Code, rec.Body.String())
	}
	// A recusa do envio em aberto solta.
	if err := d.f.s.applyPayment(context.Background(), mercadopago.Payment{ID: open.PaymentID, Status: "rejected", ExternalReference: d.id}); err != nil {
		t.Fatal(err)
	}
	d.wantStatus(t, orders.StatusFailed)
}

// A resposta do próprio envio solta a reserva mesmo sem a chave nos dados extras.
func TestCardRefusalReplyWithoutKeyStillReleases(t *testing.T) {
	d := newCardDesk(t)
	d.refuse(t)
	d.gw.reply = func(in mercadopago.CardPaymentInput) (mercadopago.CardPayment, error) {
		p := d.charge(in, "rejected")
		p.SiteKey = ""
		return mercadopago.CardPayment{Payment: p}, nil
	}
	d.touch(t)
	if o := d.wantStatus(t, orders.StatusFailed); o.MP.SiteCardOpen != nil {
		t.Fatalf("envio segue aberto: %+v", o.MP.SiteCardOpen)
	}
}
