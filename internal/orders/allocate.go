package orders

import (
	"opdeals/internal/packs"
	"opdeals/internal/pricing"
	"slices"
	"sort"

	"opdeals/internal/trades"
)

type Pick struct {
	TradeID string
	Qty     int
}

func Eligible(ts []trades.Trade) []trades.Trade {
	out := make([]trades.Trade, 0, len(ts))
	for _, t := range ts {
		if t.Status != "holding" || !t.Listed || t.AskBRL <= 0 {
			continue
		}
		if t.Qty <= 0 {
			t.Qty = 1
		}
		out = append(out, t)
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].BuyDate != out[j].BuyDate {
			if out[i].BuyDate == "" {
				return false
			}
			if out[j].BuyDate == "" {
				return true
			}
			return out[i].BuyDate < out[j].BuyDate
		}
		return out[i].CreatedAt.Before(out[j].CreatedAt)
	})
	return out
}

func Available(ts []trades.Trade) int {
	n := 0
	for _, t := range Eligible(ts) {
		n += t.Qty
	}
	return n
}

func UnitPrice(ts []trades.Trade) (float64, bool) {
	price := 0.0
	found := false
	for _, t := range Eligible(ts) {
		if !found || t.AskBRL < price {
			price = t.AskBRL
			found = true
		}
	}
	return price, found
}

func CardUnitPrice(ts []trades.Trade) (float64, bool) {
	price := 0.0
	found := false
	for _, t := range Eligible(ts) {
		card := pricing.Card(t.AskBRL, t.CardBRL)
		if !found || card < price {
			price = card
			found = true
		}
	}
	return price, found
}

func UnitPriceFor(ts []trades.Trade, method PaymentMethod) (float64, bool) {
	if method == PaymentCard {
		return CardUnitPrice(ts)
	}
	return UnitPrice(ts)
}

func HasCardPrice(ts []trades.Trade) bool {
	for _, t := range Eligible(ts) {
		if pricing.Card(t.AskBRL, t.CardBRL) > t.AskBRL {
			return true
		}
	}
	return false
}

func ShipsFrom(ts []trades.Trade) string {
	latest := ""
	for _, t := range Eligible(ts) {
		if t.ShipsFrom > latest {
			latest = t.ShipsFrom
		}
	}
	return latest
}

func Allocate(ts []trades.Trade, qty int) ([]Pick, bool) {
	if qty <= 0 {
		return nil, false
	}
	picks := make([]Pick, 0, 2)
	left := qty
	for _, t := range looseFirst(Eligible(ts)) {
		take := t.Qty
		if take > left {
			take = left
		}
		picks = append(picks, Pick{TradeID: t.ID, Qty: take})
		left -= take
		if left == 0 {
			return picks, true
		}
	}
	return nil, false
}

// looseFirst deixa para o fim a unidade de dentro da embalagem fechada: ela só sai depois
// de todas as soltas, com ou sem data de compra (G705). A ordem entre as soltas não muda.
func looseFirst(ts []trades.Trade) []trades.Trade {
	slices.SortStableFunc(ts, func(a, b trades.Trade) int {
		switch inA, inB := packs.IsVirtual(a.ID), packs.IsVirtual(b.ID); {
		case inA == inB:
			return 0
		case inA:
			return 1
		}
		return -1
	})
	return ts
}
