package api

import (
	"errors"

	"opdeals/internal/trades"
)

// O painel já recusa valor negativo no campo. Aqui fica a mesma regra para quem grava
// por fora da tela. Só o valor que mudou conta: um negativo antigo, já gravado, continua
// abrindo, aceita a edição dos outros campos e pode ser corrigido.
type amount struct {
	next, stored float64
	message      string
}

func refuseNegative(amounts ...amount) error {
	for _, a := range amounts {
		if a.next < 0 && a.next != a.stored {
			return errors.New(a.message)
		}
	}
	return nil
}

func refuseNegativeTrade(next, stored trades.Trade) error {
	return refuseNegative(
		amount{float64(next.Qty), float64(stored.Qty), "A quantidade não pode ser negativa."},
		amount{next.BuyBRL, stored.BuyBRL, "O preço pago não pode ser negativo."},
		amount{next.ShippingBRL, stored.ShippingBRL, "O frete do item não pode ser negativo."},
		amount{next.OrderShippingBRL, stored.OrderShippingBRL, "O frete da compra não pode ser negativo."},
		amount{next.RefUSD, stored.RefUSD, "A referência de mercado não pode ser negativa."},
		amount{next.ManualBRL, stored.ManualBRL, "O valor atual não pode ser negativo."},
		amount{next.AskBRL, stored.AskBRL, "O preço no site não pode ser negativo."},
		amount{next.CardBRL, stored.CardBRL, "O preço no cartão não pode ser negativo."},
		amount{next.SellPrice, stored.SellPrice, "O valor da venda não pode ser negativo."},
		amount{float64(next.LigaQty), float64(stored.LigaQty), "A quantidade na Liga não pode ser negativa."},
		amount{next.LigaPriceBRL, stored.LigaPriceBRL, "O preço na Liga não pode ser negativo."},
	)
}

// refuseNegativeWrite confere as mudanças contra o que está gravado, antes de gravar
// qualquer uma. changes traz, por id, só os campos que a rota escreve.
func (s *Server) refuseNegativeWrite(gs *GameStack, changes map[string]trades.Trade) (refused, failed error) {
	clean := true
	for _, next := range changes {
		clean = clean && refuseNegativeTrade(next, trades.Trade{}) == nil
	}
	if clean {
		return nil, nil
	}
	for _, st := range s.ledgersFor(gs) {
		held, err := st.List()
		if err != nil {
			return nil, err
		}
		for _, t := range held {
			if next, ok := changes[t.ID]; ok {
				if err := refuseNegativeTrade(next, t); err != nil {
					return err, nil
				}
			}
		}
	}
	return nil, nil
}
