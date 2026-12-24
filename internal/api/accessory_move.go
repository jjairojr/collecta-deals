package api

import (
	"fmt"
	"slices"
	"time"

	"opdeals/internal/orders"
	"opdeals/internal/trades"
)

// G1035: o PUT que muda um item do jogo para acessório leva o item ao estoque
// compartilhado na hora, como o create faz. Sem isso o item ficava no jogo até
// o próximo boot (migrateAccessories), e a URL mudava sem aviso.
//
// O SKU e o slug levam o jogo, então a troca muda os dois: o pedido e o
// carrinho do site que guardam o SKU antigo, e o pedido que guarda o id do item
// com o jogo dele, deixariam de achar o item. Por isso a troca recusa nesses
// casos. Cupom não guarda SKU (só código e regras), e a novidade vem da data de
// entrega, que vai junto.

// accessoryMoveBlocker diz por que o item ainda não pode virar acessório.
// Vazio: pode.
func (s *Server) accessoryMoveBlocker(game string, t trades.Trade) (string, error) {
	if s.Checkout.Orders == nil {
		return "", nil
	}
	all, err := s.Checkout.Orders.List()
	if err != nil {
		return "", err
	}
	sku := trades.SKU(game, t)
	now := time.Now()
	for _, o := range all {
		for _, l := range o.Lines {
			if slices.Contains(l.TradeIDs, t.ID) || slices.Contains(l.ReturnedTradeIDs, t.ID) {
				return "o item saiu num pedido do site: o pedido guarda o jogo dele, então não dá para mudar para acessório", nil
			}
		}
	}
	// A reserva conta também a embalagem e o kit que seguram este SKU.
	claims, err := s.packClaims(orders.ReservedBy(all, now))
	if err != nil {
		return "", err
	}
	if claims[sku] > 0 {
		return "o item está num carrinho reservado do site: espere a reserva vencer ou cancele o pedido em Pedidos antes de mudar para acessório", nil
	}
	for _, o := range all {
		switch orders.EffectiveStatus(o, now) {
		case orders.StatusPending, orders.StatusPaid, orders.StatusOversold, orders.StatusVault:
		default:
			continue
		}
		for _, l := range o.Lines {
			if l.Game == game && l.StockKey() == sku {
				return "o item está num pedido do site em aberto: conclua ou cancele o pedido em Pedidos antes de mudar para acessório", nil
			}
		}
	}
	return "", nil
}

// moveToAccessories tira o item do jogo e grava no estoque dos acessórios, com
// a data do site e o slug antigo para o 301. Se não gravar, o item volta ao
// jogo como estava, com a edição já feita: o próximo PUT tenta de novo.
func (s *Server) moveToAccessories(gs *GameStack, id string) (trades.Trade, error) {
	taken, err := gs.Trades.Take(func(x trades.Trade) bool { return x.ID == id })
	if err != nil {
		return trades.Trade{}, err
	}
	if len(taken) != 1 {
		return trades.Trade{}, fmt.Errorf("item %s sumiu do jogo antes de mudar para acessório", id)
	}
	moved := taken[0]
	moved.SiteChangedAt = time.Now()
	if old := trades.Slug(gs.Game.ID, moved); !slices.Contains(moved.FormerSlugs, old) {
		moved.FormerSlugs = append(slices.Clone(moved.FormerSlugs), old)
	}
	if err := s.ledgerForKind(gs, moved.Kind).Append([]trades.Trade{moved}); err != nil {
		if back := gs.Trades.Append(taken); back != nil {
			return trades.Trade{}, fmt.Errorf("falha ao mover e ao devolver o item: %v", back)
		}
		return trades.Trade{}, fmt.Errorf("a edição ficou gravada, mas o item não foi para Acessórios: %w", err)
	}
	return moved, nil
}
