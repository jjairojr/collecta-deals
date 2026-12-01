package main

import (
	"testing"
	"time"
)

func (f *fixture) setCatalog(items ...catalogItem) {
	f.app.catalog = catalog{Items: items}
	f.app.loadedAt = f.now
}

func gemPack7(shipsFrom string) catalogItem {
	return catalogItem{SKU: "sealed|pokemon|gp7", Slug: "pokemon-gem-pack-vol-07", Game: "pokemon", GameLabel: "Pokémon", Kind: "sealed", Name: "(CHN) Caixa de Booster - GEM Pack Vol.7", Qty: 77, AskBRL: 350, ShipsFrom: shipsFrom, AddedAt: "2026-12-01T10:00:00Z"}
}

func gemPack2() catalogItem {
	return catalogItem{SKU: "sealed|pokemon|gp2", Slug: "pokemon-gem-pack-vol-2", Game: "pokemon", GameLabel: "Pokémon", Kind: "sealed", Name: "(CHN) Caixa de Booster - Gem Pack Vol.2", Qty: 18, AskBRL: 599.9, AddedAt: "2026-11-01T10:00:00Z"}
}

func searchSKU(t *testing.T, f *fixture, sku string) product {
	t.Helper()
	out, errText := callTool[searchOutput](t, f, "buscar_estoque", map[string]string{"consulta": "gem pack"})
	for _, p := range append(out.Exatos, out.Parecidos...) {
		if p.SKU == sku {
			return p
		}
	}
	t.Fatalf("%s não veio: %+v %q", sku, out, errText)
	return product{}
}

// Pré-venda não conta como pronta-entrega: com a data vencida, a confirmar; com a
// data de hoje ou futura, a data; produto que já chegou não muda.
func TestSearchMarksPreorder(t *testing.T) {
	cases := []struct{ shipsFrom, want string }{
		{"2026-11-30", "pré-venda, data de envio a confirmar (não é pronta-entrega)"},
		{"2026-12-01", "pré-venda, data de envio 01/12/2026, condição no link (não é pronta-entrega)"},
		{"2026-12-15", "pré-venda, data de envio 15/12/2026, condição no link (não é pronta-entrega)"},
		{"sem data", "pré-venda, data de envio a confirmar (não é pronta-entrega)"},
	}
	for _, c := range cases {
		f := newFixture(t, modeLive)
		// 23h30 de 01/12 em Goiânia já é 02/12 em UTC.
		f.now = time.Date(2026, 12, 1, 23, 30, 0, 0, saoPaulo)
		f.setCatalog(gemPack7(c.shipsFrom), gemPack2())
		p := searchSKU(t, f, gemPack7("").SKU)
		if p.PreVenda != c.want || p.Disponivel != 0 || p.QtdPreVenda != 77 {
			t.Fatalf("%s: %+v", c.shipsFrom, p)
		}
		if p.Preco != "R$ 350,00" || p.Link != "https://www.collectatcg.com.br/selado/pokemon-gem-pack-vol-07" {
			t.Fatalf("preço ou link mudou: %+v", p)
		}
		if p = searchSKU(t, f, gemPack2().SKU); p.PreVenda != "" || p.Disponivel != 18 || p.QtdPreVenda != 0 {
			t.Fatalf("produto que já chegou mudou: %+v", p)
		}
	}
}

func TestSoldOutIsNotPreorder(t *testing.T) {
	f := newFixture(t, modeLive)
	f.now = time.Date(2026, 12, 1, 12, 0, 0, 0, saoPaulo)
	it := gemPack7("2026-12-15")
	it.Qty = 0
	f.app.catalog = catalog{SoldOut: []catalogItem{it}}
	f.app.loadedAt = f.now
	out, _ := callTool[searchOutput](t, f, "buscar_estoque", map[string]string{"consulta": "gem pack vol.7"})
	if len(out.Exatos) != 0 || len(out.Esgotados) != 1 || out.Esgotados[0].PreVenda != "" {
		t.Fatalf("esgotado: %+v", out)
	}
}

func TestHighlightsDoNotCallPreorderNew(t *testing.T) {
	f := newFixture(t, modeLive)
	f.now = time.Date(2026, 12, 1, 12, 0, 0, 0, saoPaulo)
	f.setCatalog(gemPack7("2026-11-30"), gemPack2())
	out, _ := callTool[highlightsOutput](t, f, "destaques", map[string]string{"jogo": "pokemon"})
	if len(out.Itens) != 1 || out.Itens[0].Nome != gemPack2().Name {
		t.Fatalf("destaques: %+v", out.Itens)
	}
	featured := gemPack7("2026-11-30")
	featured.Featured = true
	f.setCatalog(featured, gemPack2())
	out, _ = callTool[highlightsOutput](t, f, "destaques", map[string]string{"jogo": "pokemon"})
	if len(out.Itens) != 2 || out.Itens[0].Motivo != "destaque da loja" || out.Itens[0].PreVenda == "" || out.Itens[0].Disponivel != 0 {
		t.Fatalf("destaque marcado pelo dono: %+v", out.Itens)
	}
}
