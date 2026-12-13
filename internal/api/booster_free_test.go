package api

import (
	"encoding/json"
	"io"
	"net/http"
	"path/filepath"
	"testing"

	"opdeals/internal/game"
	"opdeals/internal/logx"
	"opdeals/internal/orders"
	"opdeals/internal/shipping"
	"opdeals/internal/trades"
)

// Lote 156: com 3 ou mais boosters do 30 Anos JP o frete sai grátis, no Pix e no
// cartão, mesmo com outros itens e abaixo do mínimo de R$ 600. Desde o lote 165 a
// regra só vale ligada (FreeShippingBoosterQty, FREE_SHIPPING_BOOSTER_QTY); o padrão é
// desligada, e então só o mínimo dá frete grátis.

const (
	boosterPix  = 55.90
	boosterCard = 61.49
	// Outro booster, com o mesmo preço: não entra na regra.
	otherBoosterSKU = "sealed|pokemon|booster coleção 151 japonês|||"
)

// boosterServer é o checkout de teste com 10 boosters do 30 Anos JP e 10 de outra
// coleção, o mínimo de R$ 600 ligado, a regra dos 3 boosters ligada e a cotação com PAC.
func boosterServer(t *testing.T) *checkoutFixture {
	t.Helper()
	f := boosterServerOff(t)
	f.s.Checkout.FreeShippingBoosterQty = 3
	return f
}

// boosterServerOff é o mesmo checkout com a regra dos boosters no padrão: desligada.
func boosterServerOff(t *testing.T) *checkoutFixture {
	t.Helper()
	f := checkoutServer(t)
	pkm := trades.NewStore(filepath.Join(t.TempDir(), "pokemon.json"), logx.New(io.Discard))
	f.s.games["pokemon"] = &GameStack{Game: game.Game{ID: "pokemon", Name: "Pokémon"}, Trades: pkm}
	card := boosterCard
	listings := map[string]trades.Listing{}
	for _, name := range []string{"Booster coleção de 30 Anos Japonês", "Booster coleção 151 Japonês"} {
		b, err := pkm.Add(trades.Trade{Kind: "sealed", Name: name, Qty: 10, BuyBRL: 30, BuyDate: "2026-12-01", Status: "holding"})
		if err != nil {
			t.Fatal(err)
		}
		listings[b.ID] = trades.Listing{AskBRL: boosterPix, CardBRL: &card, Listed: true}
	}
	if _, err := pkm.SetListings(listings); err != nil {
		t.Fatal(err)
	}
	teachCard := 287.5
	if _, err := f.store.SetListings(map[string]trades.Listing{
		f.newer.ID: {AskBRL: 250, CardBRL: &teachCard, Listed: true},
		f.older.ID: {AskBRL: 250, CardBRL: &teachCard, Listed: true},
	}); err != nil {
		t.Fatal(err)
	}
	withPAC(f)
	f.s.Checkout.FreeShippingMin = 600
	return f
}

func boosterLine(sku string, qty int) map[string]interface{} {
	return map[string]interface{}{"sku": sku, "qty": qty, "unitCents": cents(boosterPix), "cardCents": cents(boosterCard)}
}

func quoteLines(t *testing.T, f *checkoutFixture, lines []map[string]interface{}, method string) []shipping.Service {
	t.Helper()
	rec := f.do(t, http.MethodPost, "/api/shipping/quote", map[string]interface{}{"cep": "04538-132", "lines": lines, "paymentMethod": method}, storefrontHeaders())
	var out struct {
		Services []shipping.Service `json:"services"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusOK {
		t.Fatalf("cotação: %d %s", rec.Code, rec.Body.String())
	}
	return out.Services
}

// freeOf devolve a única opção grátis da cotação (sem contar retirada e juntar).
func freeOf(t *testing.T, services []shipping.Service) (shipping.Service, bool) {
	t.Helper()
	var free []shipping.Service
	for _, s := range services {
		if s.ID >= 0 && s.PriceBRL == 0 {
			free = append(free, s)
		}
	}
	if len(free) > 1 {
		t.Fatalf("só uma opção sai grátis: %+v", services)
	}
	if len(free) == 0 {
		return shipping.Service{}, false
	}
	return free[0], true
}

// boosterFreeID é a opção que a cotação de teste (withPAC) deixa grátis: a mais barata,
// Mini Envios, não o PAC.
const boosterFreeID, boosterFreeCost = 17, 12.0

func TestThreeBoostersShipFree(t *testing.T) {
	teach := map[string]interface{}{"sku": teachSKU, "qty": 1, "unitCents": 25000, "cardCents": 28750}
	cases := map[string]struct {
		lines []map[string]interface{}
		free  bool
	}{
		"1 booster":                  {[]map[string]interface{}{boosterLine(freeShippingSKU, 1)}, false},
		"2 boosters":                 {[]map[string]interface{}{boosterLine(freeShippingSKU, 2)}, false},
		"3 boosters":                 {[]map[string]interface{}{boosterLine(freeShippingSKU, 3)}, true},
		"5 boosters":                 {[]map[string]interface{}{boosterLine(freeShippingSKU, 5)}, true},
		"3 boosters e outro item":    {[]map[string]interface{}{boosterLine(freeShippingSKU, 3), teach}, true},
		"2 boosters e outro item":    {[]map[string]interface{}{boosterLine(freeShippingSKU, 2), teach}, false},
		"3 de outro booster":         {[]map[string]interface{}{boosterLine(otherBoosterSKU, 3)}, false},
		"2 + 1 de boosters trocados": {[]map[string]interface{}{boosterLine(freeShippingSKU, 2), boosterLine(otherBoosterSKU, 1)}, false},
	}
	for name, c := range cases {
		for _, method := range []string{"pix", "card"} {
			t.Run(name+"/"+method, func(t *testing.T) {
				f := boosterServer(t)
				services := quoteLines(t, f, c.lines, method)
				free, ok := freeOf(t, services)
				if ok != c.free {
					t.Fatalf("grátis = %v, devia ser %v: %+v", ok, c.free, services)
				}
				if c.free && (free.ID != boosterFreeID || free.QuotedBRL != boosterFreeCost || services[0].ID != free.ID) {
					t.Fatalf("a opção grátis vem primeiro, com o custo cotado: %+v", services)
				}
			})
		}
	}
}

// CEP sem PAC (Goiânia): com 3 boosters a opção mais barata sai grátis; com 2, nada.
func TestThreeBoostersWithoutPAC(t *testing.T) {
	for _, method := range []string{"pix", "card"} {
		f := boosterServer(t)
		withoutPAC(f)
		if _, ok := freeOf(t, quoteLines(t, f, []map[string]interface{}{boosterLine(freeShippingSKU, 2)}, method)); ok {
			t.Fatalf("%s: 2 boosters sem PAC não ganham", method)
		}
		services := quoteLines(t, f, []map[string]interface{}{boosterLine(freeShippingSKU, 3)}, method)
		free, ok := freeOf(t, services)
		if !ok || free.ID != 3 || free.QuotedBRL != 25.76 || services[0].ID != 3 {
			t.Fatalf("%s: sem PAC a mais barata sai grátis: %+v", method, services)
		}
	}
}

// O pedido segue a cotação: grava frete 0 e o custo que a loja paga, e recusa o preço
// antigo (carrinho aberto antes) com a cotação nova.
func TestThreeBoostersOrderRecordsFreeShipping(t *testing.T) {
	for _, method := range []string{"pix", "card"} {
		t.Run(method, func(t *testing.T) {
			f := boosterServer(t)
			lines := []map[string]interface{}{boosterLine(freeShippingSKU, 3)}
			body := validOrderBody(1, 0)
			body["lines"], body["paymentMethod"] = lines, method
			body["shipping"] = map[string]interface{}{"serviceID": boosterFreeID, "priceBRL": boosterFreeCost}
			if rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders()); rec.Code != http.StatusConflict {
				t.Fatalf("frete cobrado com 3 boosters devia ser recusado: %d %s", rec.Code, rec.Body.String())
			}
			body["shipping"] = map[string]interface{}{"serviceID": boosterFreeID, "priceBRL": 0}
			rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
			if rec.Code != http.StatusOK {
				t.Fatalf("pedido: %d %s", rec.Code, rec.Body.String())
			}
			o := createdOrder(t, f, rec.Body.Bytes())
			unit := boosterPix
			if method == "card" {
				unit = boosterCard
			}
			if o.Shipping.PriceBRL != 0 || o.Shipping.CostBRL != boosterFreeCost || o.Totals.ShippingBRL != 0 || o.Totals.TotalBRL != round2(3*unit) {
				t.Fatalf("pedido gravado: frete=%+v total=%+v", o.Shipping, o.Totals)
			}
		})
	}
}

// Kit do mesmo booster conta as unidades; outro sku não conta.
func TestEarnsFreeShippingCountsStockUnits(t *testing.T) {
	kit := orders.Line{SKU: "kit|x", StockSKU: freeShippingSKU, Units: 3, Qty: 1}
	if !earnsFreeShipping(0, 3, 167.7, []orders.Line{kit}) {
		t.Fatal("kit de 3 boosters devia ganhar")
	}
	if earnsFreeShipping(0, 3, 111.8, []orders.Line{{SKU: freeShippingSKU, Qty: 2}}) {
		t.Fatal("2 boosters não ganham")
	}
	if earnsFreeShipping(0, 3, 0, []orders.Line{{SKU: otherBoosterSKU, Qty: 9}}) {
		t.Fatal("outro booster não ganha")
	}
	if !earnsFreeShipping(600, 3, 600, nil) || earnsFreeShipping(0, 3, 5000, nil) {
		t.Fatal("o mínimo continua como antes")
	}
	// Regra desligada (0, o padrão): nem kit nem 9 boosters ganham; o mínimo segue.
	if earnsFreeShipping(0, 0, 167.7, []orders.Line{kit}) || earnsFreeShipping(300, 0, 167.7, []orders.Line{{SKU: freeShippingSKU, Qty: 9}}) {
		t.Fatal("com a regra desligada os boosters não ganham frete grátis")
	}
	if !earnsFreeShipping(300, 0, 303, nil) {
		t.Fatal("com a regra desligada o mínimo continua valendo")
	}
}

func TestStorefrontExposesBoosterRule(t *testing.T) {
	f := checkoutServer(t)
	var out struct {
		SKU string `json:"freeShippingSKU"`
		Qty int    `json:"freeShippingQty"`
	}
	rec := f.do(t, http.MethodGet, "/api/storefront", nil, nil)
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusOK || out.SKU != "" || out.Qty != 0 {
		t.Fatalf("regra desligada (padrão) não aparece: %d %+v", rec.Code, out)
	}
	f.s.Checkout.FreeShippingBoosterQty = 3
	rec = f.do(t, http.MethodGet, "/api/storefront", nil, nil)
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusOK || out.SKU != freeShippingSKU || out.Qty != 3 {
		t.Fatalf("storefront: %d %+v", rec.Code, out)
	}
	f.s.Checkout.Quoter = nil
	rec = f.do(t, http.MethodGet, "/api/storefront", nil, nil)
	out.SKU, out.Qty = "", 0
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || out.SKU != "" || out.Qty != 0 {
		t.Fatalf("sem frete cotado a regra não aparece: %+v", out)
	}
}

// Lote 165 (Jairo, 12/12 23h10): com a regra no padrão (desligada) e o mínimo de
// R$ 300, 3 boosters (R$ 167,70) pagam frete e R$ 303 ou mais em produtos deixam a
// opção mais barata grátis, no Pix e no cartão.
func TestBoosterRuleOffByDefault(t *testing.T) {
	teach := map[string]interface{}{"sku": teachSKU, "qty": 1, "unitCents": 25000, "cardCents": 28750}
	for _, method := range []string{"pix", "card"} {
		t.Run(method, func(t *testing.T) {
			f := boosterServerOff(t)
			f.s.Checkout.FreeShippingMin = 300
			for _, n := range []int{3, 5} {
				if _, ok := freeOf(t, quoteLines(t, f, []map[string]interface{}{boosterLine(freeShippingSKU, n)}, method)); ok {
					t.Fatalf("%d boosters com a regra desligada devem pagar frete", n)
				}
			}
			// 250 + 55,90 = R$ 305,90 no Pix: passa do mínimo.
			services := quoteLines(t, f, []map[string]interface{}{boosterLine(freeShippingSKU, 1), teach}, method)
			free, ok := freeOf(t, services)
			if !ok || free.ID != boosterFreeID || free.QuotedBRL != boosterFreeCost || services[0].ID != free.ID {
				t.Fatalf("acima de R$ 300 a mais barata sai grátis: %+v", services)
			}
		})
	}
}

// O pedido com 3 boosters e frete 0 é recusado quando a regra está desligada.
func TestBoosterRuleOffOrderRefusesFreeShipping(t *testing.T) {
	f := boosterServerOff(t)
	f.s.Checkout.FreeShippingMin = 300
	body := validOrderBody(1, 0)
	body["lines"], body["paymentMethod"] = []map[string]interface{}{boosterLine(freeShippingSKU, 3)}, "pix"
	body["shipping"] = map[string]interface{}{"serviceID": boosterFreeID, "priceBRL": 0}
	if rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders()); rec.Code != http.StatusConflict {
		t.Fatalf("frete 0 com 3 boosters e a regra desligada devia ser recusado: %d %s", rec.Code, rec.Body.String())
	}
}
