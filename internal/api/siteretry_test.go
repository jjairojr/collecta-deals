package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/orders"
)

// Lote 121: depois de uma recusa do cartão no site, a página do pedido manda tentar de novo
// pelo cartão do site, que confere o estoque (lote 110), e não pela página do Mercado Pago.

type retryView struct {
	Status      orders.Status `json:"status"`
	Held        bool          `json:"held"`
	SiteRefusal bool          `json:"siteRefusal"`
	InitPoint   string        `json:"initPoint"`
	CardForm    *struct {
		PublicKey       string  `json:"publicKey"`
		AmountBRL       float64 `json:"amountBRL"`
		MaxInstallments int     `json:"maxInstallments"`
	} `json:"cardForm"`
}

func (d *cardDesk) retryPage(t *testing.T) retryView {
	t.Helper()
	rec := d.f.do(t, http.MethodGet, "/api/orders/"+d.id, nil, storefrontHeaders())
	var v retryView
	if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &v) != nil {
		t.Fatalf("página do pedido: %d %s", rec.Code, rec.Body.String())
	}
	return v
}

func TestSiteRefusalRetriesInTheSiteCard(t *testing.T) {
	d := newCardDesk(t)
	d.refuse(t)
	v := d.retryPage(t)
	if v.Status != orders.StatusFailed || !v.SiteRefusal || v.Held {
		t.Fatalf("recusa no site: %+v", v)
	}
	o := d.order(t)
	if v.CardForm == nil || v.CardForm.PublicKey != "APP_USR-pub" || v.CardForm.AmountBRL != o.Totals.TotalBRL || v.CardForm.MaxInstallments < 1 {
		t.Fatalf("formulário do cartão: %+v", v.CardForm)
	}
	// Pelo cartão do site, a nova tentativa cobra (o item ainda é da loja).
	d.answers("approved", false)
	d.want(t, "tentar de novo no site", d.touch(t), http.StatusOK, approved, 2)
	if v := d.retryPage(t); v.Status != orders.StatusPaid || v.SiteRefusal || v.CardForm != nil {
		t.Fatalf("depois de pagar: %+v", v)
	}
}

func TestPageRefusalStillRetriesOnTheMercadoPagoPage(t *testing.T) {
	d := newCardDesk(t)
	pageRefusal(t, d.f, d.id, 501)
	v := d.retryPage(t)
	if v.Status != orders.StatusFailed || v.SiteRefusal || v.CardForm != nil || !v.Held || v.InitPoint == "" {
		t.Fatalf("recusa na página: %+v", v)
	}
}

// Recusado no site e depois na página: vale a última, a da página, que segura a reserva.
func TestPageRefusalAfterSiteRefusalGoesBackToThePage(t *testing.T) {
	d := newCardDesk(t)
	d.refuse(t)
	pageRefusal(t, d.f, d.id, 501)
	if v := d.retryPage(t); v.SiteRefusal || v.CardForm != nil || !v.Held {
		t.Fatalf("última recusa na página: %+v", v)
	}
}

// O item foi vendido a outra pessoa entre a recusa e o TENTAR DE NOVO: o cartão do site
// confere e não cobra.
func TestSiteRetryAfterItemSoldDoesNotCharge(t *testing.T) {
	d := newCardDesk(t) // 2 de 3 unidades
	d.refuse(t)
	other := d.deskFor(t, otherBuyer(cardOrderBody()))
	if v := d.retryPage(t); !v.SiteRefusal || v.CardForm == nil {
		t.Fatalf("a página não oferece o cartão do site: %+v", v)
	}
	d.answers("approved", false)
	rec := d.touch(t)
	d.want(t, "item vendido no meio", rec, http.StatusConflict, soldOut, 1)
	if !strings.Contains(rec.Body.String(), notCharged) {
		t.Fatalf("não diz que não cobrou: %s", rec.Body.String())
	}
	d.wantStatus(t, orders.StatusFailed)
	other.wantStatus(t, orders.StatusPending)
	if len(d.f.soldTrades(t)) != 0 {
		t.Fatal("vendeu o item da outra pessoa")
	}
}

// Sem como tentar no site (tentativas esgotadas ou chave desligada), a página não oferece o
// cartão; o site então manda ao carrinho, e não à página do Mercado Pago.
func TestSiteRefusalWithoutSiteRetry(t *testing.T) {
	d := newCardDesk(t)
	d.refuse(t)
	if _, err := d.f.s.Checkout.Orders.Update(d.id, func(o *orders.Order) { o.MP.SiteCardTries = maxSiteCardTries }); err != nil {
		t.Fatal(err)
	}
	if v := d.retryPage(t); !v.SiteRefusal || v.CardForm != nil {
		t.Fatalf("tentativas esgotadas: %+v", v)
	}
	d2 := newCardDesk(t)
	d2.refuse(t)
	d2.f.s.Checkout.CardInSite = false
	if v := d2.retryPage(t); !v.SiteRefusal || v.CardForm != nil {
		t.Fatalf("chave desligada: %+v", v)
	}
}

// Pedido de Pix ou pedido que nunca passou pelo cartão do site não muda.
func TestPixRefusalIsNotASiteRefusal(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	pageRefusal(t, f, o.ID, 501)
	d := &cardDesk{f: f, id: o.ID}
	if v := d.retryPage(t); v.SiteRefusal || v.CardForm != nil {
		t.Fatalf("pedido sem cartão no site: %+v", v)
	}
}

// A lista de pedidos da conta não leva o formulário: ele vai só na página do pedido.
func TestCardFormOnlyOnTheOrderPage(t *testing.T) {
	d := newCardDesk(t)
	d.refuse(t)
	if v := publicView(d.order(t), time.Now(), nil); !v.SiteRefusal || v.CardForm != nil {
		t.Fatalf("publicView: %+v", v)
	}
}

// Recusado sem nenhum envio pelo cartão do site (pedido de antes do 116): não é recusa no site.
func TestFailedWithoutSiteTriesIsNotASiteRefusal(t *testing.T) {
	d := newCardDesk(t)
	if _, err := d.f.s.Checkout.Orders.Update(d.id, func(o *orders.Order) { o.Status = orders.StatusFailed }); err != nil {
		t.Fatal(err)
	}
	if v := d.retryPage(t); v.Status != orders.StatusFailed || v.SiteRefusal || v.CardForm != nil {
		t.Fatalf("sem envio no site: %+v", v)
	}
}
