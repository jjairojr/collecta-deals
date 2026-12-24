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
	// Label is the seal the product page shows while the action runs, next to the
	// panel price struck through ("de R$ 74,90 por R$ 55,90").
	Label string
}

// priceActions are the actions on sale. Only the owner decides one.
var priceActions = []priceAction{
	// Ação de Natal, Jairo, 02/12/2026 ~14h20, no chat do CEO Collecta: "Quero fazer
	// uma ação de natal, booster 30 anos japones a 55,90, qualquer quantidade";
	// "55,90 Pix, 64,29 cartão"; "Até 24/12, site e loja". Na Liga fica como está.
	// Em 12/12/2026 o cartão da loja passou de Pix × 1,15 para Pix × 1,10, para
	// baixo no centavo (Jairo: "15% a mais no cartão tá mt caro, vamos abaixar pra
	// 10%, arrume isso em todos os produtos"): o cartão da ação foi de 64,29 para
	// 61,49. Depois de 24/12/2026 23:59 volta ao preço do painel (Pix 74,90,
	// cartão 82,39; era 86,14).
	{
		SKU:   "sealed|pokemon|booster coleção de 30 anos japonês|||",
		Pix:   55.90,
		Card:  61.49,
		Until: time.Date(2026, 12, 25, 0, 0, 0, 0, saoPaulo),
		Label: "Promoção de Natal até 24/12",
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

// siteChangedAt is the date the site gets for a product (G1024): the newest of
// the lot's own SiteChangedAt and the end of a price action on it that already
// ended (the price went back by itself, with no write). Never a date after now:
// a running action does not count, and neither does a stamp from the future.
func siteChangedAt(sku string, stamped, now time.Time) time.Time {
	var out time.Time
	if !stamped.After(now) {
		out = stamped
	}
	for _, a := range priceActions {
		if a.SKU == sku && !now.Before(a.Until) && a.Until.After(out) {
			out = a.Until
		}
	}
	return out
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

// panelPrices maps each listed product of a ledger to its panel Pix price (the
// highest among its lots), read before the actions change it: it is the "de" of
// "de R$ 74,90 por R$ 55,90".
func panelPrices(gameID string, all []trades.Trade) map[string]float64 {
	out := map[string]float64{}
	for _, t := range all {
		if t.Status != "holding" || !t.Listed || t.AskBRL <= 0 {
			continue
		}
		if _, ok := activePriceAction(trades.SKU(gameID, t), priceActionNow()); !ok {
			continue
		}
		sku := trades.SKU(gameID, t)
		out[sku] = max(out[sku], t.AskBRL)
	}
	return out
}

// withActionSeal puts the action's seal and the panel price on a catalog item on
// action, only when the panel price is really higher than the action price.
func withActionSeal(item storefrontItem, panel map[string]float64, now time.Time) storefrontItem {
	a, ok := activePriceAction(item.SKU, now)
	if !ok || panel[item.SKU] <= a.Pix {
		return item
	}
	item.WasBRL = round2(panel[item.SKU])
	item.Promo = a.Label
	return item
}
