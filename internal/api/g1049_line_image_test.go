package api

import (
	"testing"

	"opdeals/internal/trades"
)

// G1049: a foto da linha do pedido. A arte do anúncio vale primeiro. Sem ela, só
// carta avulsa com número ganha a foto montada pelo número; selado e acessório
// ficam sem foto, mesmo com número, para não mostrar a carta errada. Lotes e
// preços inventados, sem rede: a busca de preço é uma função do teste.

func fixedLookup(u string, ok bool) trades.PriceLookup {
	return func(number, name, set string) (float64, string, bool) {
		return 10, u, ok
	}
}

func TestG1049LineImage(t *testing.T) {
	single := trades.Trade{Number: "086", Name: "Pikachu Teste", Set: "MEG", Qty: 1}
	sealed := trades.Trade{Kind: "sealed", Number: "086", Name: "Booster Teste", Set: "MEG", Qty: 1}
	accessory := trades.Trade{Kind: "accessory", Number: "086", Name: "Sleeve Teste", Set: "MEG", Qty: 1}
	withArt := single
	withArt.ImageURL = "https://exemplo.invalid/arte.jpg"
	sealedWithArt := sealed
	sealedWithArt.ImageURL = "https://exemplo.invalid/caixa.jpg"
	noNumber := single
	noNumber.Number = ""
	other := trades.Trade{Number: "123", Name: "Charizard Teste", Set: "OBF", Qty: 1}

	for _, c := range []struct {
		name   string
		ts     []trades.Trade
		gameID string
		url    string
		ok     bool
		want   string
	}{
		{"sem lote", nil, "pokemon", "", false, ""},
		{"arte do anúncio vale primeiro", []trades.Trade{single, withArt}, "pokemon", "https://loja.invalid/product/123", true, "https://exemplo.invalid/arte.jpg"},
		{"selado com arte usa a arte", []trades.Trade{sealedWithArt}, "pokemon", "", false, "https://exemplo.invalid/caixa.jpg"},
		{"selado com número fica sem foto", []trades.Trade{sealed}, "pokemon", "https://loja.invalid/product/123", true, ""},
		{"acessório com número fica sem foto", []trades.Trade{accessory}, "pokemon", "https://loja.invalid/product/123", true, ""},
		{"avulsa sem número fica sem foto", []trades.Trade{noNumber}, "pokemon", "https://loja.invalid/product/123", true, ""},
		{"avulsa com ID do produto", []trades.Trade{single}, "pokemon", "https://loja.invalid/product/123", true, "/api/card-image?game=pokemon&number=086&productID=123&set=MEG"},
		{"lote com várias linhas usa a 1ª", []trades.Trade{single, other}, "pokemon", "", false, "/api/card-image?game=pokemon&number=086&set=MEG"},
		{"avulsa sem ID no link", []trades.Trade{single}, "pokemon", "https://loja.invalid/busca?q=086", true, "/api/card-image?game=pokemon&number=086&set=MEG"},
		{"avulsa sem preço achado", []trades.Trade{single}, "pokemon", "https://loja.invalid/product/123", false, "/api/card-image?game=pokemon&number=086&set=MEG"},
		{"one piece sem arte fica sem foto", []trades.Trade{single}, "onepiece", "https://loja.invalid/product/123", true, ""},
		{"riftbound pelo número", []trades.Trade{single}, "riftbound", "", false, "/api/card-image?game=riftbound&number=086&set=MEG"},
	} {
		t.Run(c.name, func(t *testing.T) {
			if got := lineImage(c.ts, c.gameID, fixedLookup(c.url, c.ok)); got != c.want {
				t.Fatalf("lineImage = %q, esperava %q", got, c.want)
			}
		})
	}
	if got := lineImage([]trades.Trade{single}, "pokemon", nil); got != "/api/card-image?game=pokemon&number=086&set=MEG" {
		t.Fatalf("sem busca de preço: %q", got)
	}
}
