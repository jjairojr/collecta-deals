package packs

import (
	"maps"
	"slices"
	"sort"

	"opdeals/internal/trades"
)

// Shelf é o estoque real das embalagens ligadas de um jogo: o case, a caixa e o booster.
// A mesma unidade física aparece à venda de dois jeitos, inteira e dentro da embalagem
// fechada. Aqui ela só conta uma vez (lote 219).
type Shelf struct {
	families map[string][]Link // toda a família do item, do conteúdo para a embalagem
	listed   map[string]int    // unidades à venda, sem o que está dentro de embalagem fechada
	held     map[string]int    // unidades na loja, à venda ou não
	inside   map[string]bool   // o conteúdo da embalagem fechada também está à venda
}

func NewShelf(game string, all []trades.Trade, links []Link) Shelf {
	s := Shelf{families: map[string][]Link{}, listed: map[string]int{}, held: map[string]int{}, inside: map[string]bool{}}
	for _, t := range all {
		if IsVirtual(t.ID) || t.Status != "holding" {
			continue
		}
		sku, qty := trades.SKU(game, t), max(t.Qty, 1)
		s.held[sku] += qty
		if forSale(t) {
			s.listed[sku] += qty
		}
	}
	scoped := leafFirst(ForGame(links, game))
	for _, l := range scoped {
		template, ok := Template(game, all, l.ChildSKU)
		s.inside[l.ChildSKU] = ok && forSale(template)
	}
	// leafFirst põe o vínculo de dentro antes: cada embalagem herda a família do conteúdo.
	for _, l := range scoped {
		family := append(append([]Link(nil), s.families[l.ChildSKU]...), l)
		for _, f := range family {
			s.families[f.ChildSKU] = family
		}
		s.families[l.ParentSKU] = family
	}
	return s
}

func forSale(t trades.Trade) bool {
	return t.Listed && t.AskBRL > 0
}

// Linked diz se o item faz parte de alguma embalagem ligada.
func (s Shelf) Linked(sku string) bool {
	return len(s.families[sku]) > 0
}

// Level cresce com a embalagem: booster 0, caixa 1, case 2.
func (s Shelf) Level(sku string) int {
	family := s.families[sku]
	for i, l := range family {
		if l.ChildSKU == sku {
			return i
		}
	}
	return len(family)
}

// Fits diz se o carrinho cabe na loja junto do que os outros pedidos reservam, pague quem
// pagar primeiro. A reserva que o balcão vendeu não sai mais da loja, então a conta não desconta
// a reserva inteira: passa por tudo o que os outros ainda podem levar, e o carrinho tem de
// caber depois de cada um desses casos. Assim a unidade que falta falta só para quem reservou.
// São duas contas: fitsAfter cuida do que os outros levam em qualquer ordem de pagamento, e
// fitsInTurn, do que eles só levam se um pagar antes do outro.
func (s Shelf) Fits(sku string, reserved, cart map[string]int) bool {
	if s.holds(sku, reserved) {
		return s.holds(sku, sum(reserved, cart))
	}
	family := s.families[sku]
	if len(family) == 0 {
		return s.fitsAfter([]string{sku}, nil, reserved, cart)
	}
	levels := make([]string, 0, len(family)+1)
	for _, l := range slices.Backward(family) {
		levels = append(levels, l.ParentSKU)
	}
	return s.fitsAfter(append(levels, family[0].ChildSKU), nil, reserved, cart) && s.fitsInTurn(family, 0, reserved, cart)
}

// fitsAfter percorre, da embalagem para o conteúdo, o que os outros ainda podem levar. No
// último nível basta o máximo: quem cabe depois dele cabe depois de menos.
func (s Shelf) fitsAfter(levels []string, taken, reserved, cart map[string]int) bool {
	sku := levels[0]
	with := func(n int) map[string]int { return sum(taken, map[string]int{sku: n}) }
	most := sort.Search(reserved[sku], func(n int) bool { return !s.holds(sku, with(n+1)) })
	if len(levels) == 1 {
		return s.holds(sku, sum(with(most), cart))
	}
	for n := range most + 1 {
		if !s.fitsAfter(levels[1:], with(n), reserved, cart) {
			return false
		}
	}
	return true
}

// fitsInTurn percorre, do conteúdo para a embalagem, como a loja pode ficar depois que os outros
// pagam numa ordem possível. Quem compra uma caixa abre o case, e as caixas que sobram dele podem
// abrir para quem reservou booster: sozinho, esse booster não saía. opened são as unidades deste
// nível que já abriram para o de baixo. Para cada número de embalagens abertas basta os outros
// levarem o máximo: com mais na loja, o carrinho também cabe.
func (s Shelf) fitsInTurn(family []Link, opened int, reserved, cart map[string]int) bool {
	sku, units := family[0].ChildSKU, family[0].Units
	for n := 0; n == 0 || s.inside[sku]; n++ {
		if want := reserved[sku]; n > 0 && want+opened <= s.listed[sku]+(n-1)*units {
			return true // ninguém precisa abrir mais uma
		}
		taken, after := s.take(sku, n*units, opened, reserved[sku])
		if after.held[sku] < 0 || taken < n {
			continue // só com mais uma aberta os outros chegam a este ponto
		}
		if len(family) > 1 {
			if !after.fitsInTurn(family[1:], n, reserved, cart) {
				return false
			}
			continue
		}
		top := family[0].ParentSKU
		if _, after = after.take(top, 0, n, reserved[top]); after.held[top] >= 0 && !after.holds(sku, cart) {
			return false
		}
	}
	return true
}

// take tira da loja as unidades de sku que abriram para o nível de baixo e até want das que
// estão à venda, com added a mais, saídas da embalagem de cima. Qual unidade abriu, a à venda ou
// a fora do site, não dá para saber: os outros levam pela conta maior, e sobra a menor.
func (s Shelf) take(sku string, added, opened, want int) (int, Shelf) {
	listed, held := s.listed[sku]+added, s.held[sku]+added-opened
	taken := max(min(want, listed, held), 0)
	s.listed, s.held = maps.Clone(s.listed), maps.Clone(s.held)
	s.held[sku] = held - taken
	s.listed[sku] = max(min(listed-opened, held)-taken, 0)
	return taken, s
}

func sum(a, b map[string]int) map[string]int {
	out := make(map[string]int, len(a)+len(b))
	maps.Copy(out, a)
	for sku, n := range b {
		out[sku] += n
	}
	return out
}

// holds diz se tudo o que want pede da família de sku sai do estoque real, em qualquer ordem
// de pagamento. A baixa abre um nível por vez: a caixa que falta sai de um case fechado, e o
// booster que falta, de uma caixa que já está solta e ninguém levou. Os outros itens de want
// não entram na conta.
func (s Shelf) holds(sku string, want map[string]int) bool {
	family := s.families[sku]
	if len(family) == 0 {
		return want[sku] <= s.listed[sku]
	}
	opened := 0
	for _, l := range family {
		missing := want[l.ChildSKU] - s.listed[l.ChildSKU]
		if !s.opens(l.ChildSKU, opened, want) || missing > 0 && !s.inside[l.ChildSKU] {
			return false
		}
		opened = packsFor(missing, l.Units)
	}
	top := family[len(family)-1].ParentSKU
	return want[top] <= s.listed[top] && s.opens(top, opened, want)
}

// Room é quantas unidades de sku ainda cabem num pedido novo, até limit, descontado o que os
// outros pedidos reservam.
func (s Shelf) Room(sku string, reserved map[string]int, limit int) int {
	return sort.Search(limit, func(n int) bool {
		return !s.Fits(sku, reserved, map[string]int{sku: n + 1})
	})
}

// opens diz se sobram na loja as embalagens a abrir, depois das que saem fechadas.
func (s Shelf) opens(sku string, n int, want map[string]int) bool {
	if n == 0 {
		return true
	}
	if want[sku] > 0 {
		return n+min(want[sku], s.listed[sku]) <= s.listed[sku]
	}
	return n <= s.held[sku]
}

// packsFor é quantas embalagens de units unidades abrir para cobrir as que faltam.
func packsFor(missing, units int) int {
	if missing <= 0 {
		return 0
	}
	return (missing + units - 1) / units
}
