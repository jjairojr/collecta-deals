package packs

import (
	"maps"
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

// Fits diz se tudo o que want pede da família de sku sai do estoque real, em qualquer ordem
// de pagamento. A baixa abre um nível por vez: a caixa que falta sai de um case fechado, e o
// booster que falta, de uma caixa que já está solta e ninguém levou. Os outros itens de want
// não entram na conta.
func (s Shelf) Fits(sku string, want map[string]int) bool {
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
	want := make(map[string]int, len(reserved)+1)
	maps.Copy(want, reserved)
	refused := sort.Search(limit+1, func(n int) bool {
		want[sku] = reserved[sku] + n
		return !s.Fits(sku, want)
	})
	return max(refused-1, 0)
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
