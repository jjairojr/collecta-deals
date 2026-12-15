package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"path/filepath"
	"slices"
	"testing"

	"opdeals/internal/kits"
	"opdeals/internal/orders"
	"opdeals/internal/packs"
	"opdeals/internal/shipping"
	"opdeals/internal/syncqueue"
	"opdeals/internal/trades"
)

// Lote 219 (G701): o carrinho com o case fechado e as caixas dele. A mesma caixa aparecia no
// site de dois jeitos, solta e dentro do case, e o pedido contava as duas.

type cartLine struct {
	sku string
	qty int
}

const linkBoosterSKU = "sealed|onepiece|booster op18|||"

var linkPrices = map[string]int64{linkCaseSKU: 800000, linkBoxSKU: 70000, linkBoosterSKU: 3000}

// orderCart manda o pedido e devolve a resposta. Na recusa, só o disponível de cada item.
func (p *packFixture) orderCart(t *testing.T, buyer int, lines ...cartLine) (string, map[string]int) {
	t.Helper()
	in := make([]map[string]any, 0, len(lines))
	for _, l := range lines {
		in = append(in, orderLine(l.sku, l.qty, linkPrices[l.sku]))
	}
	rec := p.do(t, http.MethodPost, "/api/orders", kitOrderBody(buyer, in...), storefrontHeaders())
	var out struct {
		ID    string        `json:"id"`
		Error string        `json:"error"`
		Lines []lineProblem `json:"lines"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	if rec.Code == http.StatusOK {
		return out.ID, nil
	}
	if rec.Code != http.StatusConflict || out.Error != "out_of_stock" || len(out.Lines) == 0 {
		t.Fatalf("recusa = %d %s", rec.Code, rec.Body)
	}
	left := make(map[string]int)
	for _, l := range out.Lines {
		left[l.SKU] = l.Available
	}
	return "", left
}

// fixed é o que o site faz com a recusa (capLines): desce ao que há, e quem acabou sai.
func fixed(lines []cartLine, left map[string]int) []cartLine {
	out := make([]cartLine, 0, len(lines))
	for _, l := range lines {
		if n, short := left[l.sku]; short {
			l.qty = min(l.qty, n)
		}
		if l.qty > 0 {
			out = append(out, l)
		}
	}
	return out
}

func TestCartCountsEachBoxOnce(t *testing.T) {
	cases, boxes := func(n int) cartLine { return cartLine{linkCaseSKU, n} }, func(n int) cartLine { return cartLine{linkBoxSKU, n} }
	// A loja tem 2 cases de 12 caixas e 1 caixa solta: 25 caixas.
	for _, c := range []struct {
		name  string
		other []cartLine
		cart  []cartLine
		left  map[string]int
	}{
		{"2 cases e 13 caixas: só 1 caixa sobra fora dos cases", nil, []cartLine{cases(2), boxes(13)}, map[string]int{linkBoxSKU: 1}},
		{"outro segura 13 caixas, eu levo 1 case e 1 caixa", []cartLine{boxes(13)}, []cartLine{cases(1), boxes(1)}, map[string]int{linkBoxSKU: 0}},
		{"outro segura 1 case, eu levo 1 case e 2 caixas", []cartLine{cases(1)}, []cartLine{cases(1), boxes(2)}, map[string]int{linkBoxSKU: 1}},
		{"outro segura 1 case e 1 caixa, eu levo 2 cases", []cartLine{cases(1), boxes(1)}, []cartLine{cases(2)}, map[string]int{linkCaseSKU: 1}},
		{"mais cases do que há, com caixas", nil, []cartLine{cases(3), boxes(5)}, map[string]int{linkCaseSKU: 2, linkBoxSKU: 1}},
		{"25 de 25: 2 cases e 1 caixa", nil, []cartLine{cases(2), boxes(1)}, nil},
		{"25 de 25: 1 case e 13 caixas", nil, []cartLine{cases(1), boxes(13)}, nil},
		{"25 de 25 com outro comprador", []cartLine{boxes(12)}, []cartLine{cases(1), boxes(1)}, nil},
		{"só caixas, todas", nil, []cartLine{boxes(25)}, nil},
		{"só caixas, uma a mais", nil, []cartLine{boxes(26)}, map[string]int{linkBoxSKU: 25}},
	} {
		for _, turned := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s/invertido=%v", c.name, turned), func(t *testing.T) {
				p := packServer(t, 1)
				if c.other != nil {
					if id, _ := p.orderCart(t, 1, c.other...); id == "" {
						t.Fatal("o outro pedido devia caber")
					}
				}
				before, err := p.s.Checkout.Orders.List()
				if err != nil {
					t.Fatal(err)
				}
				cart := slices.Clone(c.cart)
				if turned {
					slices.Reverse(cart)
				}
				id, left := p.orderCart(t, 0, cart...)
				if (id != "") != (c.left == nil) || fmt.Sprint(left) != fmt.Sprint(c.left) {
					t.Fatalf("pedido %q, disponível %v; quero %v", id, left, c.left)
				}
				if c.left == nil {
					return
				}
				if after, err := p.s.Checkout.Orders.List(); err != nil || len(after) != len(before) {
					t.Fatalf("a recusa gravou pedido: %d antes, %d depois, %v", len(before), len(after), err)
				}
				if id, again := p.orderCart(t, 0, fixed(cart, left)...); id == "" {
					t.Fatalf("o carrinho ajustado não passou: %v", again)
				}
			})
		}
	}
}

// rivalQuoter faz outro comprador fechar o pedido no meio do meu, durante a cotação.
type rivalQuoter struct {
	shipping.Quoter
	rival func()
}

func (q *rivalQuoter) Quote(ctx context.Context, from, to string, products []shipping.Product) ([]shipping.Service, error) {
	if rival := q.rival; rival != nil {
		q.rival = nil
		rival()
	}
	return q.Quoter.Quote(ctx, from, to, products)
}

// A conta se repete na trava que grava o pedido: quem chega no meio também conta.
func TestCartIsCheckedAgainWhenTheOrderIsSaved(t *testing.T) {
	p := packServer(t, 1)
	p.s.Checkout.Quoter = &rivalQuoter{Quoter: p.quoter, rival: func() {
		if id, left := p.orderCart(t, 1, cartLine{linkBoxSKU, 13}); id == "" {
			t.Errorf("o outro pedido devia caber: %v", left)
		}
	}}
	if id, left := p.orderCart(t, 0, cartLine{linkCaseSKU, 1}, cartLine{linkBoxSKU, 2}); id != "" || fmt.Sprint(left) != fmt.Sprint(map[string]int{linkBoxSKU: 0}) {
		t.Fatalf("pedido %q, disponível %v", id, left)
	}
}

// chainServer tem case, caixa e booster ligados: 3 caixas no case, 2 boosters na caixa.
func chainServer(t *testing.T, have [3]int) *packFixture {
	t.Helper()
	p := &packFixture{kitFixture: &kitFixture{checkoutFixture: checkoutServer(t)}}
	p.s.Packs = packs.NewStore(filepath.Join(t.TempDir(), "packs.json"))
	p.s.SyncQueue = syncqueue.NewStore(filepath.Join(t.TempDir(), "syncqueue.json"))
	for i, name := range []string{"Case OP18", "Box OP18", "Booster OP18"} {
		sku := []string{linkCaseSKU, linkBoxSKU, linkBoosterSKU}[i]
		tr, err := p.store.Add(trades.Trade{Kind: "sealed", Name: name, Set: "SEALED", Qty: max(have[i], 1), BuyBRL: 10, BuyDate: "2026-10-07", Status: "holding"})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := p.store.SetListings(map[string]trades.Listing{tr.ID: {AskBRL: float64(linkPrices[sku]) / 100, Listed: true}}); err != nil {
			t.Fatal(err)
		}
		if have[i] == 0 {
			if _, err := p.store.Sell(tr.ID, trades.Sale{Qty: 1, SellPrice: 1, SellCurrency: "BRL", SellDate: "2026-10-08"}); err != nil {
				t.Fatal(err)
			}
		}
	}
	for _, l := range []packs.Link{
		{Game: "onepiece", ParentSKU: linkCaseSKU, ChildSKU: linkBoxSKU, Units: 3},
		{Game: "onepiece", ParentSKU: linkBoxSKU, ChildSKU: linkBoosterSKU, Units: 2},
	} {
		if _, err := p.s.Packs.Add(l); err != nil {
			t.Fatal(err)
		}
	}
	return p
}

// Com estoque pequeno, todo pedido aceito sai de verdade, pague quem pagar primeiro. Todo
// pedido recusado passa com a quantidade que a recusa manda, e com 1 a mais não passa.
func TestAcceptedCartsAlwaysLeaveTheStore(t *testing.T) {
	var carts [][]cartLine
	for n := 1; n < 2*5*4; n++ {
		var cart []cartLine
		for _, l := range []cartLine{{linkBoosterSKU, n / 10}, {linkCaseSKU, n % 2}, {linkBoxSKU, n / 2 % 5}} {
			if l.qty > 0 {
				cart = append(cart, l)
			}
		}
		carts = append(carts, cart)
	}
	others := [][]cartLine{nil, {{linkBoxSKU, 1}}, {{linkBoosterSKU, 1}}, {{linkBoxSKU, 2}, {linkBoosterSKU, 1}}}
	accepted, refused := 0, 0
	for _, have := range [][3]int{{1, 1, 0}, {1, 2, 1}, {2, 0, 1}, {0, 3, 0}} {
		for _, other := range others {
			p := chainServer(t, have)
			theirs := ""
			if other != nil {
				if theirs, _ = p.orderCart(t, 1, other...); theirs == "" {
					continue
				}
			}
			for _, cart := range carts {
				where := fmt.Sprintf("loja %v, outro %v, carrinho %v", have, other, cart)
				mine, left := p.orderCart(t, 0, cart...)
				turned := slices.Clone(cart)
				slices.Reverse(turned)
				if id, again := p.orderCart(t, 0, turned...); (id == "") != (mine == "") || fmt.Sprint(left) != fmt.Sprint(again) {
					t.Fatalf("%s: a ordem mudou a resposta: %v e %v", where, left, again)
				}
				if mine == "" {
					refused++
					ok := fixed(cart, left)
					if len(ok) > 0 {
						if id, again := p.orderCart(t, 0, ok...); id == "" {
							t.Fatalf("%s: ajustado para %v, não passou: %v", where, ok, again)
						}
					}
					continue
				}
				accepted++
				for _, first := range []int{0, 1} {
					if first == 1 && other == nil {
						continue
					}
					q := chainServer(t, have)
					var ids [2]string
					ids[0], _ = q.orderCart(t, 0, cart...)
					if other != nil {
						if ids[1], _ = q.orderCart(t, 1, other...); ids[1] == "" {
							t.Fatalf("%s: na ordem contrária não coube", where)
						}
					}
					for i, buyer := range []int{first, 1 - first} {
						if ids[buyer] == "" {
							continue
						}
						if o := q.paid(t, q.order(t, ids[buyer]), int64(700+i)); o.Status != orders.StatusPaid {
							t.Fatalf("%s, paga primeiro %d: comprador %d ficou %s %q", where, first, buyer, o.Status, o.Notes)
						}
					}
				}
			}
		}
	}
	if accepted < 50 || refused < 50 {
		t.Fatalf("poucos casos: %d aceitos, %d recusados", accepted, refused)
	}
}

func TestLinkedPacksDoNotChangeOtherCarts(t *testing.T) {
	// O mesmo estoque sem e com a família case e caixa na loja.
	reply := func(linked bool, lines ...map[string]any) (int, string) {
		k := kitServer(t)
		kit6 := k.createKit(t, 6, 150)
		for _, l := range lines {
			if l["sku"] == "kit6" {
				l["sku"] = kit6.SKU
			}
		}
		if linked {
			k.s.Packs = packs.NewStore(filepath.Join(t.TempDir(), "packs.json"))
			if _, err := k.s.Packs.Add(packs.Link{Game: "onepiece", ParentSKU: linkCaseSKU, ChildSKU: linkBoxSKU, Units: 12}); err != nil {
				t.Fatal(err)
			}
		}
		for i := range lines {
			if lines[i]["sku"] == "box" {
				lines[i]["sku"] = linkBoxSKU
			}
		}
		rec := k.do(t, http.MethodPost, "/api/orders", kitOrderBody(0, lines...), storefrontHeaders())
		if rec.Code == http.StatusOK {
			return rec.Code, ""
		}
		return rec.Code, rec.Body.String()
	}
	for _, c := range []struct {
		name  string
		code  int
		lines func() []map[string]any
	}{
		{"6 boosters avulsos", 200, func() []map[string]any { return []map[string]any{orderLine(packSKU, 6, 3000)} }},
		{"o Kit 6 do painel", 200, func() []map[string]any { return []map[string]any{orderLine("kit6", 1, 15000)} }},
		{"Kit 6 e 4 avulsos: 10 de 10", 200, func() []map[string]any {
			return []map[string]any{orderLine("kit6", 1, 15000), orderLine(packSKU, 4, 3000)}
		}},
		{"Kit 6 e 5 avulsos: falta 1", 409, func() []map[string]any {
			return []map[string]any{orderLine("kit6", 1, 15000), orderLine(packSKU, 5, 3000)}
		}},
		{"11 avulsos de 10", 409, func() []map[string]any { return []map[string]any{orderLine(packSKU, 11, 3000)} }},
	} {
		t.Run(c.name, func(t *testing.T) {
			code, body := reply(false, c.lines()...)
			linkedCode, linkedBody := reply(true, c.lines()...)
			if code != c.code || linkedCode != code || linkedBody != body {
				t.Fatalf("sem família %d %s; com família %d %s", code, body, linkedCode, linkedBody)
			}
		})
	}
}

// O kit de um booster que também sai da caixa: as unidades do kit contam na família.
func TestKitOfALinkedPackCountsItsUnits(t *testing.T) {
	p := chainServer(t, [3]int{0, 2, 1}) // 1 booster solto e 2 caixas de 2: 5 boosters
	all, err := p.store.List()
	if err != nil {
		t.Fatal(err)
	}
	p.s.Kits = kits.NewStore(filepath.Join(t.TempDir(), "kits.json"))
	for _, tr := range all {
		if trades.SKU("onepiece", tr) == linkBoosterSKU {
			p.newLot = tr
		}
	}
	kit := p.createKit(t, 3, 80)
	linkPrices[kit.SKU] = 8000
	t.Cleanup(func() { delete(linkPrices, kit.SKU) })
	if id, left := p.orderCart(t, 0, cartLine{kit.SKU, 1}, cartLine{linkBoxSKU, 2}); id != "" || left[linkBoxSKU] != 0 && left[kit.SKU] != 0 {
		t.Fatalf("3 boosters abrem 1 caixa, e as 2 caixas já saíram: %q %v", id, left)
	}
	if id, left := p.orderCart(t, 0, cartLine{kit.SKU, 1}, cartLine{linkBoxSKU, 1}); id == "" {
		t.Fatalf("1 kit e 1 caixa cabem: %v", left)
	}
}

// O cartão recusado que tenta de novo passa pela mesma conta.
func TestCardRetryCountsTheWholeCart(t *testing.T) {
	p := packServer(t, 1)
	id, _ := p.orderCart(t, 0, cartLine{linkBoxSKU, 1}, cartLine{linkCaseSKU, 1})
	o := p.order(t, id)
	if err := p.s.stillInStock(o, map[string]int{linkBoxSKU: 12}); err != nil {
		t.Fatalf("25 de 25: %v", err)
	}
	if err := p.s.stillInStock(o, map[string]int{linkBoxSKU: 13}); !errors.Is(err, errSoldOut) {
		t.Fatalf("26 de 25: %v", err)
	}
}

// A cotação de frete responde como antes, mesmo com o carrinho que o pedido recusa.
func TestQuoteIgnoresTheSharedStock(t *testing.T) {
	p := packServer(t, 1)
	rec := p.do(t, http.MethodPost, "/api/shipping/quote", map[string]any{
		"cep": "01310-100", "lines": []map[string]any{orderLine(linkCaseSKU, 2, 800000), orderLine(linkBoxSKU, 13, 70000)},
	}, storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("cotação = %d %s", rec.Code, rec.Body)
	}
}
