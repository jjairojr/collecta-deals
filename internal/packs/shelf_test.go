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
						if got := shelf.Fits(sku, nil, demand); got != real {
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
		if got := shelf.Fits(boxSKU, nil, c.want); got != c.fits {
			t.Errorf("%s: cabe = %v", c.name, got)
		}
	}
	single := "sealed|onepiece|booster 30 anos|||"
	shelf := NewShelf("onepiece", append(stock(true, true), holding("z", "Booster 30 Anos", 6, true)), chain())
	if shelf.Linked(single) || !shelf.Linked(boosterSKU) || !shelf.Fits(single, nil, map[string]int{single: 6, caseSKU: 9}) || shelf.Fits(single, nil, map[string]int{single: 7}) {
		t.Error("o item sem embalagem não depende das outras")
	}
	if over := map[string]int{single: 7}; shelf.Room(single, over, 9) != 0 || !shelf.Fits(single, over, nil) {
		t.Error("o item sem embalagem, com reserva que o balcão vendeu, não tem mais para vender")
	}
	// O case fora do site também abre para a caixa reservada, e dela saem os boosters.
	offSite := shelfStock([3]int{1, 0, 4})
	offSite[0].Listed = false
	shelf = NewShelf("onepiece", offSite, chain())
	if got := shelf.Room(boxSKU, map[string]int{boxSKU: 1, boosterSKU: 5}, 99); got != 10 {
		t.Errorf("com o case fora do site cabem %d caixas, quero 10", got)
	}
	// Dos 3 cases, 2 à venda, as reservas abrem 2. O que sobra pode ser o de fora do site.
	offSite = append(shelfStock([3]int{2, 0, 0}), holding("c", "Case", 1, false))
	shelf = NewShelf("onepiece", offSite, chain())
	if got := shelf.Room(caseSKU, map[string]int{boxSKU: 12, boosterSKU: 1}, 9); got != 0 {
		t.Errorf("com 1 dos 3 cases fora do site cabem %d, quero 0", got)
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
		if !shelf.Fits(boxSKU, nil, held) {
			continue
		}
		stock, _ := Expand("onepiece", all, links)
		claims := Claims("onepiece", all, links, held)
		for _, sku := range []string{caseSKU, boxSKU} {
			room := 0
			for want := (map[string]int{caseSKU: held[caseSKU], boxSKU: held[boxSKU]}); room < 99; room++ {
				want[sku]++
				if !shelf.Fits(sku, nil, want) {
					break
				}
			}
			if shown := qtyOf(stock, sku) - claims[sku]; shown != room {
				t.Fatalf("loja %v, reservado %v: pela reserva sobram %d de %s, o pedido aceita %d", have, held, shown, sku, room)
			}
		}
	}
}

// parts chama f com cada parte de held que a loja ainda entrega: é o que os outros compradores
// podem levar até o carrinho novo pagar.
func parts(shelf Shelf, held map[string]int, f func(taken map[string]int)) {
	for c := range held[caseSKU] + 1 {
		for x := range held[boxSKU] + 1 {
			for o := range held[boosterSKU] + 1 {
				if taken := (map[string]int{caseSKU: c, boxSKU: x, boosterSKU: o}); shelf.Fits(boxSKU, nil, taken) {
					f(taken)
				}
			}
		}
	}
}

// inTurn chama f com cada loja em que os outros podem deixar a nossa, contada à mão: eles levam
// uma unidade por vez, em toda ordem, e cada uma é a solta ou sai da embalagem de cima.
func inTurn(have, held [3]int, perCase, perBox int, f func(have [3]int)) {
	seen := map[[6]int]bool{}
	var visit func(h, w [3]int)
	visit = func(h, w [3]int) {
		at := [6]int{h[0], h[1], h[2], w[0], w[1], w[2]}
		if seen[at] {
			return
		}
		seen[at] = true
		f(h)
		for i := range h {
			next, left := h, w
			if left[i]--; left[i] < 0 {
				continue
			}
			if next[i] == 0 {
				if i == 0 || next[i-1] == 0 {
					continue
				}
				next[i-1]--
				next[i] = []int{0, perCase, perBox}[i]
			}
			next[i]--
			visit(next, left)
		}
	}
	visit(have, held)
}

// Com reserva que a loja ainda entrega ou que o balcão já vendeu: o carrinho cabe quando sai
// depois de qualquer parte que os outros ainda possam levar, em qualquer ordem ou numa só.
// Room é a última quantidade assim.
func TestCartFitsAfterWhateverTheOthersTake(t *testing.T) {
	links := chain()
	links[0].Units, links[1].Units = 3, 2
	lost, sold := 0, 0
	shelves := map[[3]int]Shelf{}
	after := func(have [3]int) Shelf {
		if _, ok := shelves[have]; !ok {
			shelves[have] = NewShelf("onepiece", shelfStock(have), links)
		}
		return shelves[have]
	}
	for n := 0; n < 3*4*3*3*6*6; n++ {
		have := [3]int{n % 3, n / 3 % 4, n / 12 % 3}
		held := map[string]int{caseSKU: n / 36 % 3, boxSKU: n / 108 % 6, boosterSKU: n / 648}
		shelf := NewShelf("onepiece", shelfStock(have), links)
		for _, base := range []map[string]int{{}, {caseSKU: 1}, {boxSKU: 1}, {caseSKU: 1, boxSKU: 2, boosterSKU: 1}} {
			for _, sku := range []string{caseSKU, boxSKU, boosterSKU} {
				room := 30
				parts(shelf, held, func(taken map[string]int) {
					for k := 0; k <= room; k++ {
						if !shelf.Fits(sku, nil, sum(sum(taken, base), map[string]int{sku: k})) {
							room = k - 1
						}
					}
				})
				if !shelf.Fits(sku, nil, held) {
					inTurn(have, [3]int{held[caseSKU], held[boxSKU], held[boosterSKU]}, 3, 2, func(left [3]int) {
						for k := 0; k <= room; k++ {
							if !after(left).Fits(sku, nil, sum(base, map[string]int{sku: k})) {
								room = k - 1
							}
						}
					})
				}
				for _, k := range []int{max(room, 0), room + 1} {
					if got := shelf.Fits(sku, held, sum(base, map[string]int{sku: k})); got != (k <= room) {
						t.Fatalf("loja %v, reservado %v, carrinho %v e %d de %s: cabe = %v", have, held, base, k, sku, got)
					}
				}
				if len(base) > 0 {
					continue
				}
				if got := shelf.Room(sku, held, 30); got != room {
					t.Fatalf("loja %v, reservado %v: cabem %d de %s, quero %d", have, held, got, sku, room)
				}
				if got := shelf.Room(sku, held, 1); got != min(room, 1) {
					t.Fatalf("loja %v, reservado %v: com limite 1, %d", have, held, got)
				}
				if !shelf.Fits(sku, nil, held) {
					lost++
					if room > 0 {
						sold++
					}
				}
			}
		}
	}
	if lost == 0 || sold == 0 || sold == lost {
		t.Fatalf("com reserva perdida no balcão: %d lojas, %d ainda vendem", lost, sold)
	}
}

// A loja grande, com a reserva de um case que o balcão vendeu.
func TestLostCaseDoesNotStopTheRest(t *testing.T) {
	for _, c := range []struct {
		have, held, room [3]int
	}{
		{[3]int{1, 14, 0}, [3]int{2, 0, 0}, [3]int{0, 14, 14 * 24}},
		{[3]int{0, 6, 0}, [3]int{1, 0, 0}, [3]int{0, 6, 6 * 24}},
		{[3]int{2, 10, 161}, [3]int{3, 0, 0}, [3]int{0, 10, 401}},
		{[3]int{2, 10, 161}, [3]int{3, 4, 50}, [3]int{0, 6, 255}},
		// A caixa reservada abre o case, e dele sai a caixa que abre para os boosters.
		{[3]int{1, 0, 4}, [3]int{0, 1, 5}, [3]int{0, 10, 0}},
		{[3]int{3, 2, 161}, [3]int{0, 1, 198}, [3]int{2, 0, 0}},
	} {
		shelf := NewShelf("onepiece", shelfStock(c.have), chain())
		held := map[string]int{caseSKU: c.held[0], boxSKU: c.held[1], boosterSKU: c.held[2]}
		for i, sku := range []string{caseSKU, boxSKU, boosterSKU} {
			if got := shelf.Room(sku, held, 999); got != c.room[i] {
				t.Errorf("loja %v, reservado %v: cabem %d de %s, quero %d", c.have, c.held, got, sku, c.room[i])
			}
		}
	}
}
