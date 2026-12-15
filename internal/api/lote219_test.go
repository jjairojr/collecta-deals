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
	return familyServer(t, have, 3, 2)
}

func familyServer(t *testing.T, have [3]int, perCase, perBox int) *packFixture {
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
		{Game: "onepiece", ParentSKU: linkCaseSKU, ChildSKU: linkBoxSKU, Units: perCase},
		{Game: "onepiece", ParentSKU: linkBoxSKU, ChildSKU: linkBoosterSKU, Units: perBox},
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

// takes confere que o número do site é o que um pedido novo leva: nem 1 a mais, nem 1 a menos.
// O teto de 99 por item é do pedido, não do estoque.
func (p *packFixture) takes(t *testing.T, where string, want map[string]int) {
	t.Helper()
	for _, sku := range []string{linkCaseSKU, linkBoxSKU, linkBoosterSKU} {
		shown := p.shelf(t, sku)
		if n, ok := want[sku]; ok && shown != n {
			t.Fatalf("%s: o site mostra %d de %s, quero %d", where, shown, sku, n)
		}
		if shown < maxLineQty {
			if id, left := p.orderCart(t, 0, cartLine{sku, shown + 1}); id != "" || left[sku] != shown {
				t.Fatalf("%s: o site mostra %d de %s, e o pedido de 1 a mais responde %q %v", where, shown, sku, id, left)
			}
		}
		if shown == 0 {
			continue
		}
		id, left := p.orderCart(t, 0, cartLine{sku, min(shown, maxLineQty)})
		if id == "" {
			t.Fatalf("%s: o site mostra %d de %s, e o pedido só aceita %v", where, shown, sku, left)
		}
		p.move(t, id, orders.StatusCancelled)
	}
}

// Com case, caixa e booster, o número do site é o que um pedido novo aceita (G704).
func TestSiteShowsWhatANewOrderTakesInThreeLevels(t *testing.T) {
	others := [][]cartLine{nil, {{linkBoosterSKU, 1}}, {{linkBoosterSKU, 2}}, {{linkBoosterSKU, 3}}, {{linkBoxSKU, 1}}, {{linkBoxSKU, 2}}, {{linkCaseSKU, 1}}, {{linkBoxSKU, 1}, {linkBoosterSKU, 2}}, {{linkCaseSKU, 1}, {linkBoosterSKU, 1}}}
	checked := 0
	for _, have := range [][3]int{{1, 1, 0}, {1, 2, 1}, {2, 0, 1}, {0, 3, 0}, {2, 3, 2}} {
		for _, other := range others {
			p := chainServer(t, have)
			if other != nil {
				if id, _ := p.orderCart(t, 1, other...); id == "" {
					continue
				}
			}
			p.takes(t, fmt.Sprintf("loja %v, outro %v", have, other), nil)
			checked++
		}
	}
	if checked < 30 {
		t.Fatalf("poucos casos: %d", checked)
	}
}

// counterSells vende 1 no balcão, com a confirmação que o painel pede quando há reserva.
func (p *packFixture) counterSells(t *testing.T, sku string) {
	t.Helper()
	all, err := p.store.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, tr := range all {
		if tr.Status == "holding" && trades.SKU("onepiece", tr) == sku {
			if rec := counterSell(t, p.checkoutFixture, tr.ID, 1, true); rec.Code != http.StatusOK {
				t.Fatalf("venda no balcão: %d %s", rec.Code, rec.Body)
			}
			return
		}
	}
	t.Fatalf("a loja não tem %s", sku)
}

// O balcão vendeu uma embalagem que um pedido do site segura. Ela falta só para aquele pedido:
// o resto continua à venda, no site e no pedido, e nada é vendido duas vezes.
func TestCounterSaleOnlyStopsTheOrderThatLostTheUnit(t *testing.T) {
	const perCase, perBox = 12, 24
	for _, c := range []struct {
		name       string
		have       [3]int
		held       []cartLine
		sold       string
		room, free map[string]int // o que o site mostra depois da venda, e depois que a reserva sai
		pays       orders.Status  // como fica o pedido que reservou, quando paga
	}{
		{
			"2 cases e 14 caixas, 2 cases reservados", [3]int{2, 14, 0}, []cartLine{{linkCaseSKU, 2}}, linkCaseSKU,
			map[string]int{linkCaseSKU: 0, linkBoxSKU: 14}, map[string]int{linkCaseSKU: 1, linkBoxSKU: 26}, orders.StatusOversold,
		},
		{
			"1 case e 6 caixas, 1 case reservado", [3]int{1, 6, 0}, []cartLine{{linkCaseSKU, 1}}, linkCaseSKU,
			map[string]int{linkCaseSKU: 0, linkBoxSKU: 6}, map[string]int{linkCaseSKU: 0, linkBoxSKU: 6}, orders.StatusOversold,
		},
		{
			"3 cases, 10 caixas e 161 boosters, 3 cases reservados", [3]int{3, 10, 161}, []cartLine{{linkCaseSKU, 3}}, linkCaseSKU,
			map[string]int{linkCaseSKU: 0, linkBoxSKU: 10, linkBoosterSKU: 401}, map[string]int{linkCaseSKU: 2, linkBoxSKU: 34, linkBoosterSKU: 401}, orders.StatusOversold,
		},
		{
			"2 cases e 14 caixas, 1 case reservado: nada falta", [3]int{2, 14, 0}, []cartLine{{linkCaseSKU, 1}}, linkCaseSKU,
			map[string]int{linkCaseSKU: 0, linkBoxSKU: 14}, map[string]int{linkCaseSKU: 1, linkBoxSKU: 26}, orders.StatusPaid,
		},
		{
			"2 cases e 14 caixas, 38 caixas reservadas", [3]int{2, 14, 0}, []cartLine{{linkBoxSKU, 38}}, linkBoxSKU,
			map[string]int{linkCaseSKU: 0, linkBoxSKU: 0}, map[string]int{linkCaseSKU: 2, linkBoxSKU: 37}, orders.StatusOversold,
		},
		{
			"1 case e 6 caixas, 1 case e 6 caixas reservados", [3]int{1, 6, 0}, []cartLine{{linkCaseSKU, 1}, {linkBoxSKU, 6}}, linkCaseSKU,
			map[string]int{linkCaseSKU: 0, linkBoxSKU: 0}, map[string]int{linkCaseSKU: 0, linkBoxSKU: 6}, orders.StatusOversold,
		},
	} {
		setup := func(t *testing.T) (*packFixture, string) {
			p := familyServer(t, c.have, perCase, perBox)
			id, left := p.orderCart(t, 1, c.held...)
			if id == "" {
				t.Fatalf("a reserva devia caber: %v", left)
			}
			p.counterSells(t, c.sold)
			return p, id
		}
		t.Run(c.name, func(t *testing.T) {
			p, held := setup(t)
			p.takes(t, "reserva aberta", c.room)
			for _, back := range []orders.Status{orders.StatusCancelled, orders.StatusExpired} {
				q, id := setup(t)
				if back == orders.StatusExpired {
					q.expire(t, id)
				} else {
					q.move(t, id, back)
				}
				q.takes(t, "reserva "+string(back), c.free)
			}
			// O cartão em análise segura o mesmo que o pedido que espera o pagamento.
			p.gw.mu.Lock()
			p.gw.payments[50] = cardPayment(50, held, "in_process", "pending_review_manual", 2)
			p.gw.mu.Unlock()
			p.notify(t, 50)
			p.takes(t, "cartão em análise", c.room)
		})
		// Os dois pagam, nas duas ordens: quem comprou depois leva o que o site mostrou, e quem
		// reservou só fica sem estoque quando a unidade dele já saiu no balcão.
		for sku, n := range c.room {
			if n == 0 {
				continue
			}
			for _, first := range []int{0, 1} {
				t.Run(fmt.Sprintf("%s/leva %s, paga primeiro %d", c.name, sku, first), func(t *testing.T) {
					p, held := setup(t)
					mine, left := p.orderCart(t, 0, cartLine{sku, min(n, maxLineQty)})
					if mine == "" {
						t.Fatalf("o pedido devia caber: %v", left)
					}
					ids, want := [2]string{mine, held}, [2]orders.Status{orders.StatusPaid, c.pays}
					for i, who := range []int{first, 1 - first} {
						if o := p.paid(t, p.order(t, ids[who]), int64(700+i)); o.Status != want[who] {
							t.Fatalf("o pedido %d ficou %s %q, quero %s", who, o.Status, o.Notes, want[who])
						}
					}
				})
			}
		}
	}
}

// Quem reservou a caixa abre o case, e a caixa que sobra dele abre para quem reservou booster. O
// pedido novo leva o que o site mostra, pague quem pagar primeiro. Só quem reservou a unidade que
// o balcão vendeu pode ficar sem.
func TestCounterSaleCountsWhatTheOthersTakeInOneOrder(t *testing.T) {
	for _, c := range []struct {
		name   string
		have   [3]int
		held   []cartLine // um comprador cada; o último, que reservou caixa, nunca perde
		sold   cartLine
		room   map[string]int
		takes  string
		orders int
	}{
		{
			"1 case e 5 boosters, balcão vende 1 booster", [3]int{1, 0, 5}, []cartLine{{linkBoosterSKU, 5}, {linkBoxSKU, 1}}, cartLine{linkBoosterSKU, 1},
			map[string]int{linkCaseSKU: 0, linkBoxSKU: 10, linkBoosterSKU: 0}, linkBoxSKU, 6,
		},
		{
			"3 cases, 10 caixas e 161 boosters, balcão vende 8 caixas", [3]int{3, 10, 161}, []cartLine{{linkBoosterSKU, 99}, {linkBoosterSKU, 99}, {linkBoxSKU, 1}}, cartLine{linkBoxSKU, 8},
			map[string]int{linkCaseSKU: 2}, linkCaseSKU, 24,
		},
	} {
		setup := func(t *testing.T) (*packFixture, []string) {
			p := familyServer(t, c.have, 12, 24)
			ids := []string{""}
			for i, l := range c.held {
				id, left := p.orderCart(t, i+1, l)
				if id == "" {
					t.Fatalf("a reserva devia caber: %v", left)
				}
				ids = append(ids, id)
			}
			for range c.sold.qty {
				p.counterSells(t, c.sold.sku)
			}
			return p, ids
		}
		t.Run(c.name, func(t *testing.T) {
			p, _ := setup(t)
			p.takes(t, "reservas abertas", c.room)
			seen := 0
			var pay func(order, left []int)
			pay = func(order, left []int) {
				for i, who := range left {
					pay(append(slices.Clone(order), who), slices.Delete(slices.Clone(left), i, i+1))
				}
				if len(left) > 0 {
					return
				}
				seen++
				p, ids := setup(t)
				id, short := p.orderCart(t, 0, cartLine{c.takes, c.room[c.takes]})
				if id == "" {
					t.Fatalf("o pedido devia caber: %v", short)
				}
				ids[0] = id
				for i, who := range order {
					o := p.paid(t, p.order(t, ids[who]), int64(700+i))
					if o.Status != orders.StatusPaid && (who == 0 || who == len(ids)-1) {
						t.Errorf("ordem %v: o pedido %d ficou %s %q", order, who, o.Status, o.Notes)
					}
				}
			}
			who := make([]int, len(c.held)+1)
			for i := range who {
				who[i] = i
			}
			pay(nil, who)
			if seen != c.orders {
				t.Fatalf("conferi %d ordens de pagamento, quero %d", seen, c.orders)
			}
		})
	}
}
