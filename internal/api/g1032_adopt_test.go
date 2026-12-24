package api

// G1032: testes do adoptRecordedSales (G393, já na main). Fixam o filtro de SKU
// e o limite "t.Qty > missing", os dois mutantes vivos da QA (A7 e A8). Só dado
// inventado.

import (
	"slices"
	"testing"

	"opdeals/internal/orders"
	"opdeals/internal/trades"
)

// adoptFixture monta um pedido do site de uma linha Teach e grava no estoque as
// vendas dadas, todas do mesmo comprador do pedido e pelo canal do site.
func adoptFixture(t *testing.T, qty int, have []string, sales ...trades.Trade) (*checkoutFixture, orders.Order) {
	t.Helper()
	f := checkoutServer(t)
	o := orders.Order{
		ID:     "pedido-g1032",
		Number: 41,
		Buyer:  orders.Buyer{Name: "Bia Exemplo"},
		Lines:  []orders.Line{{SKU: teachSKU, Game: "onepiece", Name: "Teach", Qty: qty, UnitBRL: 250, TradeIDs: have}},
	}
	for i := range sales {
		sales[i].Status = "sold"
		sales[i].Buyer = siteBuyer(&o)
		sales[i].Channel = trades.ChannelSite
		sales[i].SellCurrency = "BRL"
		sales[i].SellDate = "2026-12-20"
	}
	if err := f.store.Append(sales); err != nil {
		t.Fatal(err)
	}
	return f, o
}

func teachSale(id string, qty int) trades.Trade {
	return trades.Trade{ID: id, Number: "OP16-080", Name: "Teach", Set: "OP16", Qty: qty, BuyBRL: 100, BuyDate: "2026-09-01", SellPrice: 250 * float64(qty)}
}

// A7: uma venda do mesmo comprador, no mesmo pedido do site, mas de outra carta,
// não entra na linha do Teach. A venda certa, que vem depois, entra.
func TestAdoptSkipsSaleOfAnotherSKU(t *testing.T) {
	shanks := trades.Trade{ID: "venda-shanks", Number: "OP16-081", Name: "Shanks", Set: "OP16", Qty: 1, BuyBRL: 80, BuyDate: "2026-09-01", SellPrice: 200}
	f, o := adoptFixture(t, 1, nil, shanks, teachSale("venda-teach", 1))
	if err := f.s.adoptRecordedSales(&o); err != nil {
		t.Fatal(err)
	}
	got := o.Lines[0].TradeIDs
	if slices.Contains(got, "venda-shanks") {
		t.Fatalf("venda de outra carta entrou na linha do Teach: %v", got)
	}
	if !slices.Equal(got, []string{"venda-teach"}) {
		t.Fatalf("linha do Teach = %v, quero [venda-teach]", got)
	}
}

// A8: uma venda maior que o que falta na linha não entra, nem pela metade. A
// venda que cabe, que vem depois, entra, e a linha fecha com as 2 unidades.
func TestAdoptSkipsSaleBiggerThanMissing(t *testing.T) {
	f, o := adoptFixture(t, 2, nil, teachSale("venda-tres", 3), teachSale("venda-duas", 2))
	if err := f.s.adoptRecordedSales(&o); err != nil {
		t.Fatal(err)
	}
	if got := o.Lines[0].TradeIDs; !slices.Equal(got, []string{"venda-duas"}) {
		t.Fatalf("linha de 2 unidades = %v, quero só [venda-duas]", got)
	}
}

// O que falta desconta as vendas que a linha já guarda: com 1 de 2 já guardada,
// uma venda de 2 não cabe e uma de 1 entra.
func TestAdoptCountsWhatTheLineAlreadyHas(t *testing.T) {
	f, o := adoptFixture(t, 2, []string{"venda-guardada"},
		teachSale("venda-guardada", 1), teachSale("venda-duas", 2), teachSale("venda-uma", 1))
	if err := f.s.adoptRecordedSales(&o); err != nil {
		t.Fatal(err)
	}
	if got := o.Lines[0].TradeIDs; !slices.Equal(got, []string{"venda-guardada", "venda-uma"}) {
		t.Fatalf("linha = %v, quero [venda-guardada venda-uma]", got)
	}
}

// Venda que cabe exatamente: duas de 1 fecham a linha de 2, e uma terceira de 1
// fica de fora porque a linha já está cheia.
func TestAdoptStopsWhenTheLineIsFull(t *testing.T) {
	f, o := adoptFixture(t, 2, nil, teachSale("venda-a", 1), teachSale("venda-b", 1), teachSale("venda-c", 1))
	if err := f.s.adoptRecordedSales(&o); err != nil {
		t.Fatal(err)
	}
	if got := o.Lines[0].TradeIDs; !slices.Equal(got, []string{"venda-a", "venda-b"}) {
		t.Fatalf("linha = %v, quero [venda-a venda-b]", got)
	}
}

// Só entra venda gravada, do comprador deste pedido, pelo canal do site. Um lote
// ainda em estoque, a venda de outro comprador e a venda do mesmo nome pela Liga
// ficam de fora; a venda certa, que vem por último, entra.
func TestAdoptOnlyTakesThisOrdersSiteSales(t *testing.T) {
	f, o := adoptFixture(t, 1, nil)
	buyer := siteBuyer(&o)
	holding := teachSale("lote-em-estoque", 1)
	holding.Status, holding.Buyer, holding.Channel = "holding", buyer, trades.ChannelSite
	other := teachSale("venda-outro-comprador", 1)
	other.Status, other.Buyer, other.Channel = "sold", "Davi Exemplo — Site #41", trades.ChannelSite
	liga := teachSale("venda-liga", 1)
	liga.Status, liga.Buyer, liga.Channel = "sold", buyer, trades.ChannelLiga
	right := teachSale("venda-certa", 1)
	right.Status, right.Buyer, right.Channel = "sold", buyer, trades.ChannelSite
	if err := f.store.Append([]trades.Trade{holding, other, liga, right}); err != nil {
		t.Fatal(err)
	}
	if err := f.s.adoptRecordedSales(&o); err != nil {
		t.Fatal(err)
	}
	if got := o.Lines[0].TradeIDs; !slices.Equal(got, []string{"venda-certa"}) {
		t.Fatalf("linha = %v, quero só [venda-certa]", got)
	}
}

// A11: o que falta desconta a quantidade da venda, não 1 por venda. Numa linha
// de 3, a 1ª venda de 2 entra e falta 1; a 2ª venda de 2 não cabe; a venda de 1
// fecha a linha. São 3 unidades, nunca 4 ou 5.
func TestAdoptCountsTheUnitsOfEachSale(t *testing.T) {
	f, o := adoptFixture(t, 3, nil, teachSale("venda-duas-a", 2), teachSale("venda-duas-b", 2), teachSale("venda-uma", 1))
	if err := f.s.adoptRecordedSales(&o); err != nil {
		t.Fatal(err)
	}
	got := o.Lines[0].TradeIDs
	if !slices.Equal(got, []string{"venda-duas-a", "venda-uma"}) {
		t.Fatalf("linha de 3 unidades = %v, quero [venda-duas-a venda-uma]", got)
	}
	qty := map[string]int{"venda-duas-a": 2, "venda-duas-b": 2, "venda-uma": 1}
	units := 0
	for _, id := range got {
		units += qty[id]
	}
	if units != 3 {
		t.Fatalf("a linha pegou %d unidades, quero 3", units)
	}
}
