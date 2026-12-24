package api

import (
	"fmt"
	"slices"
	"time"

	"opdeals/internal/orders"
	"opdeals/internal/packs"
	"opdeals/internal/trades"
)

// G1035: o PUT que muda um item do jogo para acessório leva o item ao estoque
// compartilhado na hora, como o create faz. Sem isso o item ficava no jogo até
// o próximo boot (migrateAccessories), e a URL mudava sem aviso.
//
// O SKU e o slug levam o jogo, então a troca muda os dois: o pedido e o
// carrinho do site que guardam o SKU antigo, e o pedido que guarda o id do item
// com o jogo dele, deixariam de achar o item. Por isso a troca recusa nesses
// casos. O kit e o vínculo de embalagem também guardam o SKU: o kit ou o
// conteúdo sumiriam da vitrine sem erro, então a troca recusa também. Cupom não guarda SKU (só código e regras), e a novidade vem da data de
// entrega, que vai junto.

// accessoryMoveBlocker diz por que o item ainda não pode virar acessório.
// Vazio: pode.
func (s *Server) accessoryMoveBlocker(game string, t trades.Trade) (string, error) {
	sku := trades.SKU(game, t)
	if reason, err := s.skuLinkBlocker(game, sku); reason != "" || err != nil {
		return reason, err
	}
	if s.Checkout.Orders == nil {
		return "", nil
	}
	all, err := s.Checkout.Orders.List()
	if err != nil {
		return "", err
	}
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

// skuLinkBlocker diz se um kit ou um vínculo de embalagem cita o SKU. Conta o
// kit fora do ar também: ao voltar ao ar, ele apontaria para um SKU que não
// existe mais.
func (s *Server) skuLinkBlocker(game, sku string) (string, error) {
	if s.Kits != nil {
		all, err := s.Kits.List()
		if err != nil {
			return "", err
		}
		for _, k := range all {
			if k.BaseSKU == sku {
				return "o item tem um kit montado: apague o kit no Editar do produto, em Estoque, antes de mudar para acessório", nil
			}
		}
	}
	links, err := s.packLinks()
	if err != nil {
		return "", err
	}
	if _, ok := packs.ByParent(links, game, sku); ok {
		return "o item é a caixa de um vínculo de embalagem: desfaça o vínculo no Editar do produto, em Estoque, antes de mudar para acessório", nil
	}
	if _, ok := packs.ByChild(links, game, sku); ok {
		return "o item está dentro de um vínculo de embalagem: desfaça o vínculo no Editar do produto, em Estoque, antes de mudar para acessório", nil
	}
	return "", nil
}

// moveToAccessories tira o item do jogo e grava no estoque dos acessórios, com
// a data do site e o slug antigo para o 301. O slug antigo vem do item antes
// da edição: se o mesmo PUT mudou o nome, o slug do item editado seria uma URL
// que nunca existiu. Se não gravar, o item volta ao jogo como estava, com a
// edição já feita: o próximo PUT tenta de novo.
func (s *Server) moveToAccessories(gs *GameStack, id, old string) (trades.Trade, error) {
	taken, err := gs.Trades.Take(func(x trades.Trade) bool { return x.ID == id })
	if err != nil {
		return trades.Trade{}, err
	}
	if len(taken) != 1 {
		return trades.Trade{}, fmt.Errorf("item %s sumiu do jogo antes de mudar para acessório", id)
	}
	moved := taken[0]
	moved.SiteChangedAt = time.Now()
	if !slices.Contains(moved.FormerSlugs, old) {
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
