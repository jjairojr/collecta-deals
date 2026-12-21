package api

import (
	"opdeals/internal/orders"
	"opdeals/internal/shipping"
)

// labelPackage é um pacote da etiqueta do pedido (G841, lote 270): as medidas em cm e
// o peso em kg que a cotação do frete manda, para quem gera a etiqueta não medir de
// novo. Não leva valor declarado: quanto declarar é decisão do Jairo (CEO, 20/12).
type labelPackage struct {
	Envelope bool    `json:"envelope"`
	Width    int     `json:"width"`
	Height   int     `json:"height"`
	Length   int     `json:"length"`
	WeightKG float64 `json:"weightKG"`
	Quantity int     `json:"quantity"`
}

// packItems são as linhas do pedido como a cotação do frete as empacota: unidades
// soltas e o preço de cada uma (um kit conta pelas unidades).
func packItems(lines []orders.Line) []shipping.Item {
	items := make([]shipping.Item, 0, len(lines))
	for _, l := range lines {
		items = append(items, shipping.Item{Kind: l.Kind, Name: l.Name, Qty: l.StockUnits(), UnitBRL: l.UnitBRL / float64(l.UnitsPerItem())})
	}
	return items
}

// envelopePacks são os pacotes que shipping.Pack monta em envelope: boosters soltos,
// cartas e toploaders. Os outros vão em caixa.
var envelopePacks = map[string]bool{"boosters": true, "singles": true, "toploaders": true}

// labelPackages recalcula os pacotes com a regra de hoje (shipping.Pack), só para
// pedido que vai pela transportadora. Retirada, juntar, cofre e o envio do cofre
// ficam sem pacote. O pedido salvo não muda.
func labelPackages(o orders.Order) []labelPackage {
	if o.Shipping.ServiceID <= 0 || o.VaultShip != nil || len(o.Lines) == 0 {
		return nil
	}
	packed := shipping.Pack(packItems(o.Lines))
	out := make([]labelPackage, 0, len(packed))
	for _, p := range packed {
		out = append(out, labelPackage{
			Envelope: envelopePacks[p.ID],
			Width:    p.Width,
			Height:   p.Height,
			Length:   p.Length,
			WeightKG: p.Weight,
			Quantity: max(p.Quantity, 1),
		})
	}
	return out
}
