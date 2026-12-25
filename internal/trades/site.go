package trades

import "time"

// siteView é o que o site mostra de um lote (publicItem, em
// internal/api/storefront.go). Uma mudança aqui é o que conta para
// SiteChangedAt (G1024). Ficam de fora, de propósito, o que o site não mostra:
// a flag da Liga, o entregue, as notas, o preço de compra, o frete da compra e
// as fotos além da principal.
type siteView struct {
	Kind, Number, Name, Set, Variant, Condition, GTIN string
	Qty                                               int
	AskBRL, CardBRL                                   float64
	Listed, Featured                                  bool
	ImageURL, ShipsFrom, Status                       string
}

func siteViewOf(t Trade) siteView {
	return siteView{
		Kind: t.Kind, Number: t.Number, Name: t.Name, Set: t.Set, Variant: t.Variant,
		Condition: t.Condition, GTIN: t.GTIN, Qty: max(t.Qty, 1),
		AskBRL: t.AskBRL, CardBRL: t.CardBRL, Listed: t.Listed, Featured: t.Featured,
		ImageURL: t.ImageURL, ShipsFrom: t.ShipsFrom, Status: t.Status,
	}
}

// stampSite grava SiteChangedAt só quando muda algo que o site mostra. Fora
// disso fica a data de antes, até a que veio no corpo de uma edição: só o
// servidor escreve o campo.
func stampSite(before Trade, after *Trade, now time.Time) {
	after.SiteChangedAt = before.SiteChangedAt
	if siteViewOf(before) != siteViewOf(*after) {
		after.SiteChangedAt = now
	}
}
