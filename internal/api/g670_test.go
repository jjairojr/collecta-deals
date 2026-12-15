package api

import (
	"strings"
	"testing"

	"opdeals/internal/orders"
)

// G670: o pedido atrasado com a embalagem fechada E unidades soltas do mesmo produto. A loja
// tem 2 cases de 12 caixas e 1 caixa solta: 25 caixas ao todo.

type g670Line struct {
	sku string
	qty int
}

func g670Order(t *testing.T, p *packFixture, buyer int, lines ...g670Line) orders.Order {
	t.Helper()
	price := map[string]int64{linkCaseSKU: 800000, linkBoxSKU: 70000}
	in := make([]map[string]any, 0, len(lines))
	for _, l := range lines {
		in = append(in, orderLine(l.sku, l.qty, price[l.sku]))
	}
	return p.placeOrder(t, kitOrderBody(buyer, in...))
}

func (p *packFixture) release(t *testing.T, id string, status orders.Status) {
	t.Helper()
	if status == orders.StatusExpired {
		p.expire(t, id)
		return
	}
	if _, err := p.s.Checkout.Orders.Update(id, func(o *orders.Order) { o.Status = status }); err != nil {
		t.Fatal(err)
	}
}

func TestG670LateCaseAndBoxesRespectAnotherBuyer(t *testing.T) {
	cases, boxes := func(n int) g670Line { return g670Line{linkCaseSKU, n} }, func(n int) g670Line { return g670Line{linkBoxSKU, n} }
	for _, c := range []struct {
		name        string
		late, other []g670Line
		sells       bool
	}{
		{"o outro precisa abrir 1 case, faltaria 1 caixa", []g670Line{cases(1), boxes(1)}, []g670Line{boxes(13)}, false},
		{"as caixas vêm antes do case no pedido", []g670Line{boxes(1), cases(1)}, []g670Line{boxes(13)}, false},
		{"os dois com case e caixa", []g670Line{cases(1), boxes(1)}, []g670Line{cases(1), boxes(1)}, false},
		{"o outro com 1 case, o atrasado abriria o dele", []g670Line{cases(1), boxes(2)}, []g670Line{cases(1)}, false},
		{"cabe no limite: 25 de 25", []g670Line{cases(1), boxes(1)}, []g670Line{boxes(12)}, true},
		{"cabe abrindo 1 case para o atrasado", []g670Line{cases(1), boxes(12)}, []g670Line{boxes(1)}, true},
		{"cabe com o outro no último case", []g670Line{cases(1), boxes(1)}, []g670Line{cases(1)}, true},
	} {
		for _, status := range []orders.Status{orders.StatusExpired, orders.StatusFailed, orders.StatusCancelled} {
			t.Run(c.name+"/"+string(status), func(t *testing.T) {
				p := packServer(t, 1)
				late := g670Order(t, p, 0, c.late...)
				p.release(t, late.ID, status)
				other := g670Order(t, p, 1, c.other...)

				got := p.paid(t, late, 700)
				want := orders.StatusOversold
				if c.sells {
					want = orders.StatusPaid
				}
				if got.Status != want || strings.Contains(got.Notes, takenNote) == c.sells {
					t.Fatalf("atrasado: %s %q; quero %s", got.Status, got.Notes, want)
				}
				if !c.sells && (p.held(t, linkCaseSKU) != 2 || p.held(t, linkBoxSKU) != 1) {
					t.Fatalf("o estoque mudou: %d cases, %d caixas", p.held(t, linkCaseSKU), p.held(t, linkBoxSKU))
				}
				if b := p.paid(t, other, 701); b.Status != orders.StatusPaid {
					t.Fatalf("quem pagou em dia ficou sem: %s %q", b.Status, b.Notes)
				}
				p.notify(t, 700)
				if again := p.order(t, late.ID); again.Status != got.Status || again.Notes != got.Notes {
					t.Fatalf("aviso repetido mudou o pedido: %s %q", again.Status, again.Notes)
				}
			})
		}
	}
}

// O pedido que não cabe nem sozinho é falta de estoque: a nota só fala em reserva quando o
// outro comprador segura mesmo o que o item pede, como antes.
func TestG670ShortageAloneDoesNotBlameAnotherBuyer(t *testing.T) {
	for _, c := range []struct {
		name  string
		other int
		taken bool
	}{{"ninguém reservou", 0, false}, {"o outro não precisa do case", 1, false}, {"o outro precisa abrir 1 case", 13, true}} {
		t.Run(c.name, func(t *testing.T) {
			p := packServer(t, 1)
			late := g670Order(t, p, 0, g670Line{linkCaseSKU, 2}, g670Line{linkBoxSKU, 1})
			p.release(t, late.ID, orders.StatusExpired)
			if _, err := p.s.Checkout.Orders.Update(late.ID, func(o *orders.Order) { o.Lines[1].Qty = 2 }); err != nil {
				t.Fatal(err)
			}
			if c.other > 0 {
				g670Order(t, p, 1, g670Line{linkBoxSKU, c.other})
			}
			if got := p.paid(t, late, 700); got.Status != orders.StatusOversold || strings.Contains(got.Notes, takenNote) != c.taken {
				t.Fatalf("falta de estoque: %s %q", got.Status, got.Notes)
			}
		})
	}
}

// Com case, caixa e booster (3 caixas por case, 2 boosters por caixa), o pedido atrasado só é
// pago quando caberia depois da reserva do outro, e quem reservou em dia nunca fica sem.
func TestG670LateOrderInThreeLevels(t *testing.T) {
	others := [][]cartLine{{{linkBoosterSKU, 1}}, {{linkBoosterSKU, 2}}, {{linkBoxSKU, 1}}, {{linkBoxSKU, 2}}, {{linkCaseSKU, 1}}}
	sold, held := 0, 0
	for _, have := range [][3]int{{1, 1, 0}, {1, 2, 0}, {1, 1, 1}, {2, 0, 1}} {
		for n := 1; n < 2*4*4; n++ {
			var cart []cartLine
			for _, l := range []cartLine{{linkBoosterSKU, n / 8}, {linkCaseSKU, n % 2}, {linkBoxSKU, n / 2 % 4}} {
				if l.qty > 0 {
					cart = append(cart, l)
				}
			}
			for _, other := range others {
				p := chainServer(t, have)
				late, _ := p.orderCart(t, 0, cart...)
				if late == "" {
					break
				}
				p.expire(t, late)
				onTime, _ := p.orderCart(t, 1, other...)
				if onTime == "" {
					continue
				}
				fresh := chainServer(t, have)
				fresh.orderCart(t, 1, other...)
				after, _ := fresh.orderCart(t, 0, cart...)

				got := p.paid(t, p.order(t, late), 700)
				if (got.Status == orders.StatusPaid) != (after != "") {
					t.Fatalf("loja %v, atrasado %v, reserva %v: %s %q; um pedido novo igual passa: %t", have, cart, other, got.Status, got.Notes, after != "")
				}
				if b := p.paid(t, p.order(t, onTime), 701); b.Status != orders.StatusPaid {
					t.Fatalf("loja %v, atrasado %v: quem reservou %v ficou sem: %s %q", have, cart, other, b.Status, b.Notes)
				}
				if after != "" {
					sold++
				} else {
					held++
				}
			}
		}
	}
	if sold < 30 || held < 30 {
		t.Fatalf("poucos casos: %d vendidos, %d seguros", sold, held)
	}
}

// O balcão vendeu um case que o outro comprador segura: o pedido atrasado ainda leva as caixas
// soltas, como um pedido novo, e só quem reservou o case fica sem.
func TestG670LateBoxesSellWhenTheCounterSoldTheReservedCase(t *testing.T) {
	for _, c := range []struct {
		boxes int
		want  orders.Status
	}{{14, orders.StatusPaid}, {15, orders.StatusOversold}} {
		p := familyServer(t, [3]int{2, 14, 0}, 12, 24)
		late, _ := p.orderCart(t, 0, cartLine{linkBoxSKU, c.boxes})
		p.expire(t, late)
		other, _ := p.orderCart(t, 1, cartLine{linkCaseSKU, 2})
		p.counterSells(t, linkCaseSKU)
		if got := p.paid(t, p.order(t, late), 700); got.Status != c.want {
			t.Fatalf("%d caixas atrasadas: %s %q, quero %s", c.boxes, got.Status, got.Notes, c.want)
		}
		if got := p.paid(t, p.order(t, other), 701); got.Status != orders.StatusOversold {
			t.Fatalf("quem perdeu o case ficou %s %q", got.Status, got.Notes)
		}
	}
}
