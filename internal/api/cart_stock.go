package api

import (
	"maps"
	"slices"
	"time"

	"opdeals/internal/orders"
	"opdeals/internal/packs"
	"opdeals/internal/trades"
)

// cartShortages diz o que do carrinho não cabe no estoque real, descontado o que os outros
// pedidos reservam (reserved, pelo SKU do estoque). resolveLines confere cada item sozinho;
// aqui o case, a caixa e o booster da mesma embalagem são conferidos juntos, para a mesma
// unidade não ser vendida duas vezes (G701). A embalagem maior fica com a vez, seja qual for
// a ordem do carrinho, e o disponível de cada item já conta com os outros: o site ajusta a
// quantidade uma vez, e o pedido passa.
func (s *Server) cartShortages(in []orderLineInput, idx skuIndex, res resolveResult, reserved map[string]int) ([]lineProblem, error) {
	links, err := s.packLinks()
	if err != nil || len(links) == 0 {
		return res.shortages, err
	}
	shelves := make(map[string]packs.Shelf)
	left := make(map[string]int, len(in))
	for _, l := range in {
		left[l.SKU] = l.Qty
	}
	for _, p := range res.shortages {
		left[p.SKU] = p.Available
	}
	linked := make([]orderLineInput, 0, len(in))
	for _, l := range in {
		e, ok := idx[l.SKU]
		if !ok {
			continue
		}
		shelf, seen := shelves[e.game]
		if !seen {
			st := s.ledgerForGame(e.game)
			if st == nil {
				continue
			}
			all, err := st.List()
			if err != nil {
				return nil, err
			}
			shelf = packs.NewShelf(e.game, all, links)
			shelves[e.game] = shelf
		}
		if shelf.Linked(stockSKU(e)) {
			linked = append(linked, l)
		}
	}
	slices.SortStableFunc(linked, func(a, b orderLineInput) int {
		ea, eb := idx[a.SKU], idx[b.SKU]
		return shelves[eb.game].Level(stockSKU(eb)) - shelves[ea.game].Level(stockSKU(ea))
	})
	want := make(map[string]int, len(reserved)+len(linked))
	maps.Copy(want, reserved)
	for _, l := range linked {
		e := idx[l.SKU]
		sku, qty := stockSKU(e), left[l.SKU]
		want[sku] += qty * e.units()
		for qty > 0 && !shelves[e.game].Fits(sku, want) {
			qty--
			want[sku] -= e.units()
		}
		left[l.SKU] = qty
	}
	var out []lineProblem
	for _, l := range in {
		if left[l.SKU] < l.Qty {
			out = append(out, lineProblem{SKU: l.SKU, Available: left[l.SKU]})
		}
	}
	return out, nil
}

// stockSKU é o item de onde a linha sai do estoque: o kit sai do produto avulso.
func stockSKU(e skuEntry) string {
	return trades.SKU(e.game, e.trades[0])
}

// ownAttempt escolhe os pedidos que uma nova tentativa do comprador substitui.
func ownAttempt(b orders.Buyer) func(orders.Order) bool {
	return func(o orders.Order) bool {
		return (o.Buyer.CPF == b.CPF || o.Buyer.Email == b.Email) && o.MP.SiteCardOpen == nil
	}
}

// reservedByOthers é o que os outros pedidos seguram agora. A conta que vale é a da trava que
// grava o pedido. Esta, antes dela, faz a primeira recusa já trazer o disponível certo.
func (s *Server) reservedByOthers(b orders.Buyer) (map[string]int, error) {
	all, err := s.Checkout.Orders.List()
	if err != nil {
		return nil, err
	}
	return orders.ReservedBy(slices.DeleteFunc(all, ownAttempt(b)), time.Now()), nil
}
