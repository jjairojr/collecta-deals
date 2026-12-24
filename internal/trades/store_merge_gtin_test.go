package trades

import (
	"testing"
	"time"
)

// G1013: juntar lotes não perde o código de barras. Fica o do lote mais novo
// que confere, como a loja escolhe; sem nenhum que confira, o mais novo digitado.
func TestMergeKeepsTheBarcode(t *testing.T) {
	cases := []struct {
		name  string
		codes []string // do lote mais velho para o mais novo
		want  string
	}{
		{"só o mais novo tem", []string{"", "7896192380340"}, "7896192380340"},
		{"só o mais velho tem", []string{"7896192380340", ""}, "7896192380340"},
		{"os dois têm, diferentes: fica o mais novo", []string{"810199502014", "7896192380340"}, "7896192380340"},
		{"o mais novo não confere: fica o que confere", []string{"7896192380340", "7896192380341", ""}, "7896192380340"},
		{"nenhum confere: fica o mais novo digitado", []string{"7896192380341", "810199502015"}, "810199502015"},
		{"nenhum tem", []string{"", ""}, ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			s := newTestStore(t)
			ids := make([]string, 0, len(c.codes))
			for i, code := range c.codes {
				tr, err := s.Add(Trade{Kind: "sealed", Name: "Booster Box OP-16", Qty: 1, BuyBRL: float64(100 + i), GTIN: code})
				if err != nil {
					t.Fatalf("add: %v", err)
				}
				ids = append(ids, tr.ID)
				time.Sleep(2 * time.Millisecond)
			}
			// A ordem dos ids não decide: o mais novo é pela data de criação.
			for i, j := 0, len(ids)-1; i < j; i, j = i+1, j-1 {
				ids[i], ids[j] = ids[j], ids[i]
			}
			merged, err := s.Merge(ids)
			if err != nil {
				t.Fatalf("merge: %v", err)
			}
			if merged.GTIN != c.want {
				t.Fatalf("gtin = %q, want %q", merged.GTIN, c.want)
			}
			all, err := s.List()
			if err != nil || len(all) != 1 || all[0].GTIN != c.want {
				t.Fatalf("stored = %+v (%v), want one trade with gtin %q", all, err, c.want)
			}
		})
	}
}
