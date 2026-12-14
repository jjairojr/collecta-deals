package api

import (
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"opdeals/internal/orders"
	"opdeals/internal/packs"
	"opdeals/internal/trades"
)

// Venda no balcão de item reservado no site (lote 151). Antes de vender pelo
// painel, o servidor confere se a venda come unidades que um pedido do site ainda
// não pago está segurando. Sem a confirmação de quem vende, a venda volta 409 com
// os números dos pedidos; com a confirmação, a venda passa e cada pedido recebe a
// marca orders.Order.CounterSoldAt.

const counterReservedReason = "reservado_no_site"

// counterReservation diz quais pedidos do site a venda deixaria sem o item.
// Lista vazia: a venda não mexe em reserva nenhuma.
func (s *Server) counterReservation(gs *GameStack, id string, qty int, now time.Time) ([]int, error) {
	if s.Checkout.Orders == nil {
		return nil, nil
	}
	t, game, ok, err := s.findHolding(gs, id)
	if err != nil || !ok {
		return nil, err
	}
	all, err := s.Checkout.Orders.List()
	if err != nil {
		return nil, err
	}
	held := orders.ReservedBy(all, now)
	if len(held) == 0 {
		return nil, nil
	}
	idx, err := s.buildSKUIndex()
	if err != nil {
		return nil, err
	}
	claims, err := s.packClaims(held)
	if err != nil {
		return nil, err
	}
	links, err := s.packLinks()
	if err != nil {
		return nil, err
	}
	q := qty
	if q <= 0 || q > t.Qty {
		q = max(t.Qty, 1)
	}
	sku := trades.SKU(game, t)
	removed := map[string]int{}
	if hasTrade(idx[sku], t.ID) {
		removed[sku] += q
	}
	// Uma embalagem vendida leva junto o conteúdo que o site oferece dela.
	if l, ok := packs.ByParent(links, game, sku); ok && hasTrade(idx[l.ChildSKU], packs.VirtualPrefix+t.ID) {
		removed[l.ChildSKU] += q * l.Units
	}
	hit := map[string]bool{}
	for k, n := range removed {
		claim := claims[k]
		if claim > 0 && n > orders.Available(idx[k].trades)-claim {
			hit[k] = true
			// A reserva pode estar na embalagem ou no conteúdo vinculado.
			if l, ok := packs.ByParent(links, game, k); ok {
				hit[l.ChildSKU] = true
			}
			if l, ok := packs.ByChild(links, game, k); ok {
				hit[l.ParentSKU] = true
			}
		}
	}
	if len(hit) == 0 {
		return nil, nil
	}
	return reservingOrders(all, hit, now), nil
}

// findHolding acha o item em estoque e o jogo dele, como handleTradesSell faz depois da venda.
func (s *Server) findHolding(gs *GameStack, id string) (trades.Trade, string, bool, error) {
	for _, st := range s.ledgersFor(gs) {
		all, err := st.List()
		if err != nil {
			return trades.Trade{}, "", false, err
		}
		for _, t := range all {
			if t.ID != id {
				continue
			}
			if t.Status != "holding" {
				return trades.Trade{}, "", false, nil
			}
			game := gs.Game.ID
			if t.Kind == trades.KindAccessory {
				game = accessoryGameID
			}
			return t, game, true, nil
		}
	}
	return trades.Trade{}, "", false, nil
}

func hasTrade(e skuEntry, id string) bool {
	for _, t := range e.trades {
		if t.ID == id {
			return true
		}
	}
	return false
}

func reservingOrders(all []orders.Order, skus map[string]bool, now time.Time) []int {
	nums := []int{}
	for _, o := range all {
		if !o.Reserves(now) {
			continue
		}
		for _, l := range o.Lines {
			if skus[l.StockKey()] {
				nums = append(nums, o.Number)
				break
			}
		}
	}
	sort.Ints(nums)
	return nums
}

// markCounterSold grava a marca nos pedidos que ainda reservam. Falha aqui não
// desfaz a venda, que já está gravada: fica no log.
func (s *Server) markCounterSold(nums []int, now time.Time) []int {
	if s.Checkout.Orders == nil || len(nums) == 0 {
		return nil
	}
	want := map[int]bool{}
	for _, n := range nums {
		want[n] = true
	}
	all, err := s.Checkout.Orders.List()
	if err != nil {
		fmt.Printf("[BALCAO] falha ao ler pedidos para marcar venda no balcão: %v\n", err)
		return nil
	}
	marked := []int{}
	for _, o := range all {
		if !want[o.Number] {
			continue
		}
		_, err := s.Checkout.Orders.Transact(o.ID, func(cur *orders.Order) error {
			if !cur.Reserves(now) {
				return errNotReserving
			}
			cur.MarkCounterSold(now)
			return nil
		})
		if err != nil {
			if !errors.Is(err, errNotReserving) {
				fmt.Printf("[BALCAO] falha ao marcar o pedido #%d: %v\n", o.Number, err)
			}
			continue
		}
		marked = append(marked, o.Number)
	}
	sort.Ints(marked)
	return marked
}

var errNotReserving = errors.New("pedido não reserva mais")

// clearCounterSold roda ao desfazer uma venda no balcão (ajuste do CEO no lote
// 151). O pedido com a marca que ainda reserva o item volta ao normal: sem a
// marca, sem a nota fixa e de novo na recuperação. O pedido que já não reserva
// (pago, cancelado ou vencido) mantém a marca. Falha aqui não desfaz o desfazer.
func (s *Server) clearCounterSold(game string, sale trades.Trade, now time.Time) []int {
	if s.Checkout.Orders == nil {
		return nil
	}
	sku := trades.SKU(game, sale)
	skus := map[string]bool{sku: true}
	if links, err := s.packLinks(); err == nil {
		if l, ok := packs.ByParent(links, game, sku); ok {
			skus[l.ChildSKU] = true
		}
		if l, ok := packs.ByChild(links, game, sku); ok {
			skus[l.ParentSKU] = true
		}
	} else {
		fmt.Printf("[BALCAO] falha ao ler vínculos ao desfazer venda de %s: %v\n", sale.ID, err)
	}
	all, err := s.Checkout.Orders.List()
	if err != nil {
		fmt.Printf("[BALCAO] falha ao ler pedidos ao desfazer venda de %s: %v\n", sale.ID, err)
		return nil
	}
	cleared := []int{}
	for _, o := range all {
		if o.CounterSoldAt.IsZero() || !o.Reserves(now) || !holdsAny(o, skus) {
			continue
		}
		_, err := s.Checkout.Orders.Transact(o.ID, func(cur *orders.Order) error {
			if !cur.Reserves(now) || !holdsAny(*cur, skus) || !cur.ClearCounterSold() {
				return errNotReserving
			}
			return nil
		})
		if err != nil {
			if !errors.Is(err, errNotReserving) {
				fmt.Printf("[BALCAO] falha ao tirar a marca do pedido #%d: %v\n", o.Number, err)
			}
			continue
		}
		cleared = append(cleared, o.Number)
	}
	sort.Ints(cleared)
	return cleared
}

func holdsAny(o orders.Order, skus map[string]bool) bool {
	for _, l := range o.Lines {
		if skus[l.StockKey()] {
			return true
		}
	}
	return false
}

// counterReservedText é a frase do 409 para quem lê só o texto (o painel monta a sua).
func counterReservedText(nums []int) string {
	tags := make([]string, len(nums))
	for i, n := range nums {
		tags[i] = fmt.Sprintf("#%d", n)
	}
	if len(nums) == 1 {
		return "Reservado no site para o pedido " + tags[0] + "."
	}
	return "Reservado no site para os pedidos " + strings.Join(tags[:len(tags)-1], ", ") + " e " + tags[len(tags)-1] + "."
}
