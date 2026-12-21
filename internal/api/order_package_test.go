package api

import (
	"encoding/json"
	"strings"
	"testing"

	"opdeals/internal/orders"
	"opdeals/internal/shipping"
)

// Dados inventados: nenhum pedido real.
func packOrder(serviceID int, lines ...orders.Line) orders.Order {
	return orders.Order{Lines: lines, Shipping: orders.Shipping{ServiceID: serviceID, ServiceName: "Mini Envios"}}
}

func TestLabelPackageOfSixBoosters(t *testing.T) {
	loose := orders.Line{SKU: "b1", Kind: "sealed", Name: "Booster Inventado JP", Qty: 6, UnitBRL: 55.90}
	kit := orders.Line{SKU: "b1-kit6", Kind: "sealed", Name: "Booster Inventado JP · Kit 6 un", Qty: 1, Units: 6, UnitBRL: 335.40}
	for _, l := range []orders.Line{loose, kit} {
		got := labelPackages(packOrder(17, l))
		want := []labelPackage{{Envelope: true, Width: 16, Height: 4, Length: 24, WeightKG: 0.20, Quantity: 1}}
		if len(got) != 1 || got[0] != want[0] {
			t.Fatalf("%s: %+v, quero %+v", l.Name, got, want)
		}
	}
}

func TestLabelPackageOfASealedBox(t *testing.T) {
	got := labelPackages(packOrder(1, orders.Line{SKU: "bx", Kind: "sealed", Name: "Booster Box Inventada", Qty: 2, UnitBRL: 900}))
	want := labelPackage{Envelope: false, Width: 12, Height: 16, Length: 9, WeightKG: 0.9, Quantity: 2}
	if len(got) != 1 || got[0] != want {
		t.Fatalf("%+v, quero %+v", got, want)
	}
}

// O pacote é o mesmo que a cotação do frete recebe.
func TestLabelPackageMatchesTheQuote(t *testing.T) {
	lines := []orders.Line{
		{SKU: "b1", Kind: "sealed", Name: "Booster Inventado", Qty: 3, UnitBRL: 30},
		{SKU: "c1", Kind: "single", Name: "Carta Inventada", Qty: 12, UnitBRL: 5},
		{SKU: "t1", Kind: "accessory", Name: "Toploader", Qty: 2, UnitBRL: 2},
		{SKU: "e1", Kind: "sealed", Name: "Elite Trainer Box Inventada", Qty: 1, UnitBRL: 400},
	}
	quoted := shipping.Pack(packItems(lines))
	got := labelPackages(packOrder(2, lines...))
	if len(got) != len(quoted) {
		t.Fatalf("%d pacotes, a cotação tem %d", len(got), len(quoted))
	}
	for i, p := range quoted {
		g := got[i]
		if g.Width != p.Width || g.Height != p.Height || g.Length != p.Length || g.WeightKG != p.Weight || g.Quantity != p.Quantity {
			t.Fatalf("pacote %d: %+v, cotação %+v", i, g, p)
		}
		if g.Envelope != (p.ID != "" && !strings.Contains(p.ID, "-")) {
			t.Fatalf("pacote %s: envelope=%v", p.ID, g.Envelope)
		}
	}
}

func TestLabelPackageOnlyForTheCarrier(t *testing.T) {
	booster := orders.Line{SKU: "b1", Kind: "sealed", Name: "Booster Inventado", Qty: 1, UnitBRL: 30}
	for name, o := range map[string]orders.Order{
		"retirada":       packOrder(shipping.PickupServiceID, booster),
		"juntar":         packOrder(shipping.JoinServiceID, booster),
		"cofre":          packOrder(shipping.VaultServiceID, booster),
		"envio do cofre": func() orders.Order { o := packOrder(17, booster); o.VaultShip = &orders.VaultShip{}; return o }(),
		"sem linhas":     packOrder(17),
	} {
		if got := labelPackages(o); got != nil {
			t.Fatalf("%s: %+v", name, got)
		}
	}
}

// O painel não recebe valor declarado: quanto declarar é decisão do Jairo.
func TestLabelPackageHasNoDeclaredValue(t *testing.T) {
	view := adminOrder{Order: packOrder(17, orders.Line{SKU: "b1", Kind: "sealed", Name: "Booster Inventado", Qty: 6, UnitBRL: 55.90})}
	view.Packages = labelPackages(view.Order)
	raw, err := json.Marshal(view)
	if err != nil {
		t.Fatal(err)
	}
	body := string(raw)
	if !strings.Contains(body, `"packages":[{"envelope":true,"width":16,"height":4,"length":24,"weightKG":0.2,"quantity":1}]`) {
		t.Fatalf("pacote fora do esperado: %s", body)
	}
	for _, bad := range []string{"insurance", "declar", "111.8"} {
		if strings.Contains(body, bad) {
			t.Fatalf("o painel recebe %q: %s", bad, body)
		}
	}
}
