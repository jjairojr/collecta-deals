package trades

import (
	"errors"
	"testing"
)

// G1014: selado e acessório só se juntam com lotes do mesmo produto, pelo SKU
// (o mesmo do site e do feed). Carta continua juntando versões diferentes,
// porque essa escolha é do dono.
func TestMergeRefusesDifferentProducts(t *testing.T) {
	cases := []struct {
		name    string
		parts   []Trade
		refused bool
	}{
		{"selados diferentes", []Trade{
			{Kind: "sealed", Name: "Booster Box OP-16"},
			{Kind: "sealed", Name: "Booster Box OP-15"},
		}, true},
		{"selado igual com maiúscula e espaço", []Trade{
			{Kind: "sealed", Name: "Booster Box OP-16"},
			{Kind: "sealed", Name: "  booster   box op-16 "},
		}, false},
		{"selado de mesmo nome e estado diferente", []Trade{
			{Kind: "sealed", Name: "Booster Box OP-16", Condition: "Lacrado"},
			{Kind: "sealed", Name: "Booster Box OP-16", Condition: "Caixa amassada"},
		}, true},
		{"acessórios diferentes", []Trade{
			{Kind: KindAccessory, Name: "Sleeve Preto"},
			{Kind: KindAccessory, Name: "Sleeve Azul"},
		}, true},
		{"acessório igual", []Trade{
			{Kind: KindAccessory, Name: "Sleeve Preto"},
			{Kind: KindAccessory, Name: "Sleeve Preto"},
		}, false},
		{"carta com selado", []Trade{
			{Kind: KindSingle, Name: "Kuzan", Number: "OP02-121"},
			{Kind: "sealed", Name: "Kuzan"},
		}, true},
		{"selado no meio de três", []Trade{
			{Kind: "sealed", Name: "Booster Box OP-16"},
			{Kind: "sealed", Name: "Booster Box OP-16"},
			{Kind: "sealed", Name: "Starter Deck ST-21"},
		}, true},
		{"cartas de número diferente", []Trade{
			{Kind: KindSingle, Name: "Kuzan", Number: "OP02-121"},
			{Kind: KindSingle, Name: "Kuzan", Number: "OP04-001"},
		}, false},
		{"cartas de versão e estado diferentes", []Trade{
			{Kind: KindSingle, Name: "Kuzan", Number: "OP02-121", Variant: "Parallel", Condition: "NM"},
			{Name: "Kuzan", Number: "OP02-121", Condition: "LP"},
		}, false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			s := newTestStore(t)
			ids := make([]string, 0, len(c.parts))
			for _, p := range c.parts {
				p.Qty, p.BuyBRL = 1, 50
				tr, err := s.Add(p)
				if err != nil {
					t.Fatalf("add: %v", err)
				}
				ids = append(ids, tr.ID)
			}
			_, err := s.Merge(ids)
			if c.refused {
				if !errors.Is(err, ErrMergeMixed) || !IsMergeRefusal(err) {
					t.Fatalf("Merge = %v, quero ErrMergeMixed", err)
				}
				all, lerr := s.List()
				if lerr != nil {
					t.Fatal(lerr)
				}
				if len(all) != len(c.parts) {
					t.Fatalf("recusa mexeu no estoque: %d lotes, quero %d", len(all), len(c.parts))
				}
				return
			}
			if err != nil {
				t.Fatalf("Merge = %v, quero juntar", err)
			}
		})
	}
}

func TestMergeRefusalsAreTheCallersFault(t *testing.T) {
	for _, err := range []error{ErrMergeTooFew, ErrMergeSold, ErrMergeMixed} {
		if !IsMergeRefusal(err) {
			t.Errorf("IsMergeRefusal(%v) = false", err)
		}
	}
	for _, err := range []error{nil, ErrNotFound, errors.New("disk full")} {
		if IsMergeRefusal(err) {
			t.Errorf("IsMergeRefusal(%v) = true", err)
		}
	}
}
