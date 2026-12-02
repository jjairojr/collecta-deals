package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/pricing"
)

func TestChristmasBoosterAction(t *testing.T) {
	const sku = "sealed|pokemon|booster coleção de 30 anos japonês|||"
	last := time.Date(2026, 12, 24, 23, 59, 59, 0, saoPaulo)
	a, ok := activePriceAction(sku, last)
	if !ok || a.Pix != 55.90 || a.Card != 64.29 || a.Label != "Promoção de Natal até 24/12" {
		t.Fatalf("ação de Natal em 24/12 23:59:59 = %+v, %v", a, ok)
	}
	if a.Card != pricing.CardFloor(a.Pix) {
		t.Fatalf("cartão %.2f devia ser o Pix × 1,15 = %.2f", a.Card, pricing.CardFloor(a.Pix))
	}
	if _, ok := activePriceAction(sku, time.Date(2026, 12, 2, 14, 30, 0, 0, saoPaulo)); !ok {
		t.Fatal("a ação devia valer já em 02/12")
	}
	if _, ok := activePriceAction(sku, last.Add(time.Second)); ok {
		t.Fatal("em 25/12 00:00 (Brasília) a ação devia ter acabado")
	}
	if _, ok := activePriceAction("sealed|pokemon|booster box coleção 30 anos japonesa|||", last); ok {
		t.Fatal("a ação é só do booster, não da caixa")
	}
}

// setPriceAction puts one action on the kit fixture's booster and a movable clock.
func setPriceAction(t *testing.T, a priceAction, now *time.Time) {
	t.Helper()
	oldActions, oldNow := priceActions, priceActionNow
	t.Cleanup(func() { priceActions, priceActionNow = oldActions, oldNow })
	priceActions = []priceAction{a}
	priceActionNow = func() time.Time { return *now }
}

func storefrontOf(t *testing.T, k *kitFixture) storefrontResponse {
	t.Helper()
	rec := k.do(t, http.MethodGet, "/api/storefront", nil, nil)
	var out storefrontResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func TestPriceActionOnSiteAndCheckoutNotOnPanel(t *testing.T) {
	k := kitServer(t)
	k.createKit(t, 5, 100)
	now := time.Date(2026, 12, 2, 15, 0, 0, 0, saoPaulo)
	setPriceAction(t, priceAction{SKU: packSKU, Pix: 25, Card: 28.75, Until: time.Date(2026, 12, 25, 0, 0, 0, 0, saoPaulo), Label: "Promoção de Natal até 24/12"}, &now)

	sf := storefrontOf(t, k)
	var units int
	for _, it := range sf.Items {
		if it.SKU == packSKU {
			units += it.Qty
			if it.AskBRL != 25 || it.CardBRL != 28.75 || it.WasBRL != 30 || it.Promo != "Promoção de Natal até 24/12" {
				t.Fatalf("site na ação = %+v", it)
			}
		}
	}
	if units != 10 {
		t.Fatalf("site devia ter as 10 unidades na ação, tem %d", units)
	}
	// O kit de 3 (R$ 80) sai mais caro que 3 unidades na ação (R$ 75): sai do site
	// e do checkout. O de 5 (R$ 100, R$ 20 cada) continua mais barato e fica.
	if len(sf.Kits) != 1 || sf.Kits[0].Units != 5 || sf.Kits[0].AskBRL != 100 {
		t.Fatalf("kits na ação = %+v", sf.Kits)
	}
	rec := k.do(t, http.MethodPost, "/api/orders", kitOrderBody(0, orderLine(k.kit3.SKU, 1, 8000)), storefrontHeaders())
	if rec.Code == http.StatusOK {
		t.Fatal("kit mais caro que a ação não pode ser vendido durante a ação")
	}

	// Checkout: 6 unidades no Pix ao preço da ação, sem limite por pedido.
	rec = k.do(t, http.MethodPost, "/api/orders", kitOrderBody(0, orderLine(packSKU, 6, 2500)), storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("pedido de 6 na ação: status %d %s", rec.Code, rec.Body.String())
	}
	// Cartão ao preço da ação.
	card := kitOrderBody(1, map[string]interface{}{"sku": packSKU, "qty": 1, "unitCents": 2500, "cardCents": 2875})
	card["paymentMethod"] = "card"
	if o := k.createWith(t, card); o.Lines[0].UnitBRL != 28.75 {
		t.Fatalf("cartão na ação cobrou %+v", o.Lines[0])
	}

	// O painel (que a Liga lê) continua com o preço de sempre.
	rec = k.do(t, http.MethodGet, "/api/trades?game=onepiece", nil, adminHeaders)
	var panel struct {
		Trades []struct {
			ID     string  `json:"id"`
			AskBRL float64 `json:"askBRL"`
		} `json:"trades"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &panel); err != nil {
		t.Fatal(err)
	}
	for _, tr := range panel.Trades {
		if (tr.ID == k.newLot.ID || tr.ID == k.oldLot.ID) && tr.AskBRL != 30 {
			t.Fatalf("painel mudou para %.2f", tr.AskBRL)
		}
	}

	// Acabou a ação: volta sozinho ao preço do painel, no site e no checkout.
	now = time.Date(2026, 12, 25, 0, 0, 0, 0, saoPaulo)
	after := storefrontOf(t, k)
	if len(after.Kits) == 0 {
		t.Fatal("depois da ação os kits voltam")
	}
	for _, it := range after.Items {
		if it.SKU == packSKU && (it.AskBRL != 30 || it.CardBRL != 34.5 || it.WasBRL != 0 || it.Promo != "") {
			t.Fatalf("depois da ação o site devia voltar a 30 / 34,50: %+v", it)
		}
	}
	rec = k.do(t, http.MethodPost, "/api/orders", kitOrderBody(0, orderLine(packSKU, 1, 2500)), storefrontHeaders())
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), `"unitCents":3000`) {
		t.Fatalf("depois da ação o checkout devia pedir o preço de 30: %d %s", rec.Code, rec.Body.String())
	}
}
