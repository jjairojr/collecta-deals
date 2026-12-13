package checkoutfake

import (
	"context"
	"testing"

	"opdeals/internal/shipping"
)

func hasMini(services []shipping.Service) bool {
	for _, s := range services {
		if s.ID == 17 {
			return true
		}
	}
	return false
}

// O cotador de teste tira o Mini Envios como o Melhor Envio: valor declarado acima
// do limite ou pacote grande demais.
func TestQuoterMiniEnviosLimits(t *testing.T) {
	ctx := context.Background()
	env := shipping.Product{ID: "boosters", Width: 16, Height: 4, Length: 24, Weight: 0.125, InsuranceValue: 111.80, Quantity: 1}
	got, _ := Quoter{}.Quote(ctx, "74000000", "01310100", []shipping.Product{env})
	if !hasMini(got) {
		t.Fatalf("envelope de R$ 111,80 sem Mini Envios: %+v", got)
	}
	over := env
	over.InsuranceValue = 115.50
	if got, _ := (Quoter{}).Quote(ctx, "74000000", "01310100", []shipping.Product{over}); hasMini(got) {
		t.Fatalf("R$ 115,50 declarados com Mini Envios: %+v", got)
	}
	heavy := env
	heavy.Weight = 0.5
	if got, _ := (Quoter{}).Quote(ctx, "74000000", "01310100", []shipping.Product{heavy}); hasMini(got) {
		t.Fatalf("pacote de 500 g com Mini Envios: %+v", got)
	}
}

// De 1 a 10 boosters do 30 Anos, no Pix e no cartão, o pacote que vai à cotação
// mantém o Mini Envios (lote 169: sumia a partir de 3).
func TestQuoterMiniEnviosOneToTenBoosters(t *testing.T) {
	for n := 1; n <= shipping.MaxEnvelopeBoosters; n++ {
		for _, unit := range []float64{55.9, 61.49} {
			products := shipping.Pack([]shipping.Item{{Kind: "sealed", Name: "Booster coleção de 30 Anos Japonês", Qty: n, UnitBRL: unit}})
			got, err := Quoter{}.Quote(context.Background(), "74000000", "01310100", products)
			if err != nil || !hasMini(got) {
				t.Fatalf("%d boosters a R$ %v: sem Mini Envios (%+v, %v); pacote %+v", n, unit, got, err, products)
			}
		}
	}
}

// Lote 173 (G556): toploader sozinho e 1 booster + 1 toploader, no Pix e no
// cartão, mantêm o Mini Envios.
func TestQuoterMiniEnviosToploader(t *testing.T) {
	const name = "Central TopLoader - Rígido: Transparente"
	for _, price := range []struct{ booster, toploader float64 }{{55.9, 5}, {61.49, 5.5}} {
		for _, items := range [][]shipping.Item{
			{{Kind: "accessory", Name: name, Qty: 1, UnitBRL: price.toploader}},
			{{Kind: "sealed", Name: "Booster coleção de 30 Anos Japonês", Qty: 1, UnitBRL: price.booster}, {Kind: "accessory", Name: name, Qty: 1, UnitBRL: price.toploader}},
		} {
			products := shipping.Pack(items)
			got, err := Quoter{}.Quote(context.Background(), "74000000", "01310100", products)
			if err != nil || !hasMini(got) {
				t.Fatalf("%+v: sem Mini Envios (%+v, %v); pacote %+v", items, got, err, products)
			}
		}
	}
}
