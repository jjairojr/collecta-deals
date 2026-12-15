package packs

import (
	"testing"

	"opdeals/internal/trades"
)

// delivers é o estoque contado à mão, uma unidade por vez e em toda ordem possível: a real
// primeiro e, se faltar, uma da embalagem de cima, que precisa estar solta na loja.
func delivers(cases, boxes, boosters, perCase, perBox int, want [3]int) bool {
	if want == [3]int{} {
		return true
	}
	if want[0] > 0 {
		left := [3]int{want[0] - 1, want[1], want[2]}
		if cases == 0 || !delivers(cases-1, boxes, boosters, perCase, perBox, left) {
			return false
		}
	}
	if want[1] > 0 {
		c, b := cases, boxes
		if b == 0 {
			c, b = c-1, perCase
		}
		left := [3]int{want[0], want[1] - 1, want[2]}
		if c < 0 || !delivers(c, b-1, boosters, perCase, perBox, left) {
			return false
		}
	}
	if want[2] > 0 {
		b, o := boxes, boosters
		if o == 0 {
			b, o = b-1, perBox
		}
		left := [3]int{want[0], want[1], want[2] - 1}
		if b < 0 || !delivers(cases, b, o-1, perCase, perBox, left) {
			return false
		}
	}
	return true
}

func shelfStock(qty [3]int) []trades.Trade {
	var all []trades.Trade
	for i, name := range []string{"Case", "Box", "Booster"} {
		t := holding(name, name, qty[i], true)
		if qty[i] == 0 {
			t.Qty, t.Status = 1, "sold"
		}
		all = append(all, t)
	}
	return all
}

func TestShelfFitsOnlyWhatTheRealStockDelivers(t *testing.T) {
	links := chain()
	links[0].Units, links[1].Units = 3, 2
	for name, c := range map[string]struct {
		links    []Link
		boosters int
	}{
		"case e caixa":          {links[:1], 0},
		"case, caixa e booster": {links, 5},
	} {
		t.Run(name, func(t *testing.T) {
			checked, accepted := 0, 0
			for n := 0; n < 3*4*4; n++ {
				have := [3]int{n % 3, n / 3 % 4, n / 12}
				if c.boosters == 0 && have[2] > 0 {
					continue
				}
				shelf := NewShelf("onepiece", shelfStock(have), c.links)
				for k := 0; k <= 3*10*(c.boosters+1)-1; k++ {
					want := [3]int{k % 3, k / 3 % 10, k / 30}
					demand := map[string]int{caseSKU: want[0], boxSKU: want[1], boosterSKU: want[2]}
					real := delivers(have[0], have[1], have[2], 3, 2, want)
					for _, sku := range []string{caseSKU, boxSKU} {
						if got := shelf.Fits(sku, demand); got != real {
							t.Fatalf("loja %v, pedido %v (case, caixa, booster): cabe = %v, quero %v", have, want, got, real)
						}
					}
					checked++
					if real {
						accepted++
					}
				}
			}
			if accepted == 0 || accepted == checked {
				t.Fatalf("a conferência não separou nada: %d de %d", accepted, checked)
			}
		})
	}
}

func TestShelfCountsStockOutOfTheSite(t *testing.T) {
	stock := func(cases, boxes bool) []trades.Trade {
		return []trades.Trade{holding("c", "Case", 1, cases), holding("x", "Box", 2, boxes), holding("o", "Booster", 1, true)}
	}
	for _, c := range []struct {
		name         string
		cases, boxes bool
		want         map[string]int
		fits         bool
	}{
		{"o case fora do site abre para a caixa", false, true, map[string]int{boxSKU: 14}, true},
		{"e só dá as caixas dele", false, true, map[string]int{boxSKU: 15}, false},
		{"o case fora do site não vende inteiro", false, true, map[string]int{caseSKU: 1}, false},
		{"a caixa fora do site não sai nem do case", true, false, map[string]int{boxSKU: 1}, false},
		{"a caixa fora do site abre para o booster", true, false, map[string]int{boosterSKU: 49, caseSKU: 1}, true},
		{"e não passa das que há", true, false, map[string]int{boosterSKU: 50}, false},
	} {
		shelf := NewShelf("onepiece", stock(c.cases, c.boxes), chain())
		if got := shelf.Fits(boxSKU, c.want); got != c.fits {
			t.Errorf("%s: cabe = %v", c.name, got)
		}
	}
	single := "sealed|onepiece|booster 30 anos|||"
	shelf := NewShelf("onepiece", append(stock(true, true), holding("z", "Booster 30 Anos", 6, true)), chain())
	if shelf.Linked(single) || !shelf.Linked(boosterSKU) || !shelf.Fits(single, map[string]int{single: 6, caseSKU: 9}) || shelf.Fits(single, map[string]int{single: 7}) {
		t.Error("o item sem embalagem não depende das outras")
	}
}

// Com case e caixa, a reserva que o balcão confere (Claims) dá o mesmo que o pedido aceita (Fits).
func TestShelfAgreesWithTheClaims(t *testing.T) {
	links := chain()[:1]
	links[0].Units = 3
	for n := 0; n < 3*4*3*10; n++ {
		have := [3]int{n % 3, n / 3 % 4}
		held := map[string]int{caseSKU: n / 12 % 3, boxSKU: n / 36}
		all := shelfStock(have)
		shelf := NewShelf("onepiece", all, links)
		if !shelf.Fits(boxSKU, held) {
			continue
		}
		stock, _ := Expand("onepiece", all, links)
		claims := Claims("onepiece", all, links, held)
		for _, sku := range []string{caseSKU, boxSKU} {
			room := 0
			for want := (map[string]int{caseSKU: held[caseSKU], boxSKU: held[boxSKU]}); room < 99; room++ {
				want[sku]++
				if !shelf.Fits(sku, want) {
					break
				}
			}
			if shown := qtyOf(stock, sku) - claims[sku]; shown != room {
				t.Fatalf("loja %v, reservado %v: pela reserva sobram %d de %s, o pedido aceita %d", have, held, shown, sku, room)
			}
		}
	}
}

// Room acha de uma vez o que Fits acha de um em um, com três níveis e reserva de todo tipo.
func TestRoomIsTheLastQuantityThatFits(t *testing.T) {
	links := chain()
	links[0].Units, links[1].Units = 3, 2
	for n := 0; n < 3*4*3*3*8*8; n++ {
		have := [3]int{n % 3, n / 3 % 4, n / 12 % 3}
		held := map[string]int{caseSKU: n / 36 % 3, boxSKU: n / 108 % 8, boosterSKU: n / 864}
		shelf := NewShelf("onepiece", shelfStock(have), links)
		for _, sku := range []string{caseSKU, boxSKU, boosterSKU} {
			room := 0
			for k := 1; k <= 30; k++ {
				want := map[string]int{caseSKU: held[caseSKU], boxSKU: held[boxSKU], boosterSKU: held[boosterSKU]}
				want[sku] += k
				if shelf.Fits(sku, want) {
					room = k
				}
			}
			if got := shelf.Room(sku, held, 30); got != room {
				t.Fatalf("loja %v, reservado %v: cabem %d de %s, quero %d", have, held, got, sku, room)
			}
			if got := shelf.Room(sku, held, 1); got != min(room, 1) {
				t.Fatalf("loja %v, reservado %v: com limite 1, %d", have, held, got)
			}
		}
	}
}
