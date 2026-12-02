package api

import (
	"time"

	"opdeals/internal/kits"
	"opdeals/internal/trades"
)

// priceAction is a store price with an end date, kept in the code like the
// SHIPS_BY of the pre-orders: no routine, no schedule, no panel write. While it
// runs, the site, the cart, the checkout and the Atendente (all fed by the
// sellable stock below) charge the action price; at Until they go back by
// themselves to the panel price. The panel price itself never changes, and it is
// what the Liga sync reads, so the Liga keeps its own price.
type priceAction struct {
	SKU   string
	Pix   float64
	Card  float64
	Until time.Time // first instant the action no longer applies (São Paulo time)
}

// priceActions are the actions on sale. Only the owner decides one.
var priceActions = []priceAction{
	// Ação de Natal, Jairo, 02/12/2026 ~14h20, no chat do CEO Collecta: "Quero fazer
	// uma ação de natal, booster 30 anos japones a 55,90, qualquer quantidade";
	// "55,90 Pix, 64,29 cartão"; "Até 24/12, site e loja". Na Liga fica como está.
	// Depois de 24/12/2026 23:59 volta ao preço do painel (Pix 74,90, cartão 86,14).
	{
		SKU:   "sealed|pokemon|booster coleção de 30 anos japonês|||",
		Pix:   55.90,
		Card:  64.29,
		Until: time.Date(2026, 12, 25, 0, 0, 0, 0, saoPaulo),
	},
}

// priceActionNow is the clock of the actions; tests move it.
var priceActionNow = time.Now

func activePriceAction(sku string, now time.Time) (priceAction, bool) {
	for _, a := range priceActions {
		if a.SKU == sku && now.Before(a.Until) {
			return a, true
		}
	}
	return priceAction{}, false
}

// withPriceActions returns the stock with the action price on every listed unit
// of a product on action. Units without a price or not listed stay off sale, as
// before; the input slice is not changed.
func withPriceActions(gameID string, all []trades.Trade, now time.Time) []trades.Trade {
	var out []trades.Trade
	for i, t := range all {
		if !t.Listed || t.AskBRL <= 0 {
			continue
		}
		a, ok := activePriceAction(trades.SKU(gameID, t), now)
		if !ok {
			continue
		}
		if out == nil {
			out = append([]trades.Trade(nil), all...)
		}
		out[i].AskBRL = a.Pix
		out[i].CardBRL = a.Card
	}
	if out == nil {
		return all
	}
	return out
}

// kitOnSale reports whether a kit still sells while its product is on action:
// only a kit cheaper than the same units at the action price. The others ("leve
// mais, pague menos" that would cost more) leave the site, the cart offer and the
// checkout until the action ends; a ?kit= link falls back to the single unit.
func kitOnSale(k kits.Kit, now time.Time) bool {
	a, ok := activePriceAction(k.BaseSKU, now)
	return !ok || k.AskBRL < round2(float64(k.Units)*a.Pix)
}
