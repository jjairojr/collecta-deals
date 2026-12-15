package api

import (
	"fmt"
	"slices"
	"testing"

	"opdeals/internal/orders"
	"opdeals/internal/trades"
)

// undated apaga a data de compra de tudo o que está na loja.
func (p *packFixture) undated(t *testing.T) *packFixture {
	t.Helper()
	all, err := p.store.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, tr := range all {
		if _, err := p.store.Update(tr.ID, func(u *trades.Trade) { u.BuyDate = "" }); err != nil {
			t.Fatal(err)
		}
	}
	return p
}

// G705: sem data de compra, a caixa solta sai antes de o case abrir.
func TestLooseBoxWithoutPurchaseDateLeavesFirst(t *testing.T) {
	cases, boxes := func(n int) cartLine { return cartLine{linkCaseSKU, n} }, func(n int) cartLine { return cartLine{linkBoxSKU, n} }
	// A loja tem 2 cases de 12 caixas e 1 caixa solta, cadastrada depois deles.
	for _, c := range []struct {
		name               string
		cart               []cartLine
		casesLeft, boxLeft int
	}{
		{"1 caixa: os cases continuam fechados", []cartLine{boxes(1)}, 2, 0},
		{"2 cases e 1 caixa: tudo o que há", []cartLine{cases(2), boxes(1)}, 0, 0},
		{"1 case e 1 caixa", []cartLine{cases(1), boxes(1)}, 1, 0},
		{"2 caixas: a solta e uma do case", []cartLine{boxes(2)}, 1, 11},
	} {
		for _, turned := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s/invertido=%v", c.name, turned), func(t *testing.T) {
				p := packServer(t, 1).undated(t)
				cart := slices.Clone(c.cart)
				if turned {
					slices.Reverse(cart)
				}
				id, left := p.orderCart(t, 0, cart...)
				if id == "" {
					t.Fatalf("o pedido devia caber: %v", left)
				}
				o := p.paid(t, p.order(t, id), 700)
				if o.Status != orders.StatusPaid {
					t.Fatalf("ficou %s %q", o.Status, o.Notes)
				}
				want := 0.0
				for _, l := range c.cart {
					want += float64(l.qty) * float64(linkPrices[l.sku]) / 100
				}
				if got := itemsTotal(o.Lines); got != want {
					t.Fatalf("o preço mudou: %.2f, quero %.2f", got, want)
				}
				if a, b := p.held(t, linkCaseSKU), p.held(t, linkBoxSKU); a != c.casesLeft || b != c.boxLeft {
					t.Fatalf("sobraram %d cases e %d caixas; quero %d e %d", a, b, c.casesLeft, c.boxLeft)
				}
			})
		}
	}
}

// Com três níveis e sem data nenhuma, todo carrinho aceito sai, inclusive com outro comprador.
func TestAcceptedCartsLeaveTheStoreWithoutPurchaseDates(t *testing.T) {
	paid := 0
	for _, have := range [][3]int{{1, 1, 0}, {1, 2, 1}, {2, 0, 1}} {
		for _, other := range [][]cartLine{nil, {{linkBoxSKU, 1}}, {{linkBoosterSKU, 1}}} {
			for n := 1; n < 2*5*4; n++ {
				var cart []cartLine
				for _, l := range []cartLine{{linkBoosterSKU, n / 10}, {linkCaseSKU, n % 2}, {linkBoxSKU, n / 2 % 5}} {
					if l.qty > 0 {
						cart = append(cart, l)
					}
				}
				p := chainServer(t, have).undated(t)
				var ids []string
				if other != nil {
					id, _ := p.orderCart(t, 1, other...)
					if id == "" {
						break
					}
					ids = append(ids, id)
				}
				id, _ := p.orderCart(t, 0, cart...)
				if id == "" {
					continue
				}
				for i, id := range append(ids, id) {
					if o := p.paid(t, p.order(t, id), int64(700+i)); o.Status != orders.StatusPaid {
						t.Fatalf("loja %v, outro %v, carrinho %v: ficou %s %q", have, other, cart, o.Status, o.Notes)
					}
				}
				paid++
			}
		}
	}
	if paid < 50 {
		t.Fatalf("poucos casos: %d", paid)
	}
}

// G704: com case, caixa e booster, o número do site é o que um pedido novo aceita.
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
			for _, sku := range []string{linkCaseSKU, linkBoxSKU, linkBoosterSKU} {
				shown := p.shelf(t, sku)
				where := fmt.Sprintf("loja %v, outro %v: o site mostra %d de %s", have, other, shown, sku)
				// A recusa mostra o total que um pedido novo leva.
				if id, left := p.orderCart(t, 0, cartLine{sku, shown + 1}); id != "" || left[sku] != shown {
					t.Fatalf("%s, e o pedido de %d responde %q %v", where, shown+1, id, left)
				}
				if shown == 0 {
					continue
				}
				id, left := p.orderCart(t, 0, cartLine{sku, shown})
				if id == "" {
					t.Fatalf("%s, e o pedido só aceita %v", where, left)
				}
				p.release(t, id, orders.StatusCancelled)
				checked++
			}
		}
	}
	if checked < 50 {
		t.Fatalf("poucos casos: %d", checked)
	}
}
