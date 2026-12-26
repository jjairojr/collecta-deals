package trades

import (
	"path/filepath"
	"slices"
	"testing"
	"time"
)

// G1241: juntar lotes e trocar de jogo guardam o endereço antigo do site.

func TestWithFormerSlugs(t *testing.T) {
	in := []string{"a", "hoje"}
	got := WithFormerSlugs(in, "hoje", "b", "", "a", "hoje", "b")
	if !slices.Equal(got, []string{"a", "b"}) {
		t.Fatalf("got %v, want [a b]", got)
	}
	if !slices.Equal(in, []string{"a", "hoje"}) {
		t.Fatalf("a lista recebida mudou: %v", in)
	}
	if got := WithFormerSlugs(nil, "hoje", "hoje", ""); got != nil {
		t.Fatalf("sem slug novo, got %v, want nil", got)
	}
}

func mergeStore(t *testing.T) *Store {
	t.Helper()
	now := time.Now()
	st := NewStore(filepath.Join(t.TempDir(), "trades.json"), nil)
	if err := st.Append([]Trade{
		// a é o mais antigo: é o lote que fica.
		{ID: "a", Name: "N's Zekrom", Number: "031/031", Variant: "Foil", Condition: "NM", Qty: 1, Status: "holding", CreatedAt: now.Add(-2 * time.Hour), UpdatedAt: now},
		{ID: "b", Name: "N's Zekrom Pokemon Center Exclusive", Number: "031/031", Variant: "Foil", Condition: "NM", Qty: 1, Status: "holding", CreatedAt: now.Add(-time.Hour), UpdatedAt: now, FormerSlugs: []string{"onepiece-velho"}},
		{ID: "c", Name: "N's Zekrom", Number: "031/031", Variant: "Foil", Condition: "NM", Qty: 2, Status: "holding", CreatedAt: now, UpdatedAt: now},
		{ID: "d", Name: "Outro", Number: "001/031", Qty: 1, Status: "holding", CreatedAt: now, UpdatedAt: now},
	}); err != nil {
		t.Fatal(err)
	}
	return st
}

func pkmSlug(t Trade) string { return Slug("pokemon", t) }

func TestMergeKeepsTheSlugsOfTheLotsThatGo(t *testing.T) {
	st := mergeStore(t)
	before, _ := st.List()
	var b Trade
	for _, x := range before {
		if x.ID == "b" {
			b = x
		}
	}
	got, err := st.MergeKeepingSlugs([]string{"b", "a"}, pkmSlug)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"onepiece-velho", pkmSlug(b)}
	if got.ID != "a" || !slices.Equal(got.FormerSlugs, want) {
		t.Fatalf("juntado %s com formerSlugs %v, want a com %v", got.ID, got.FormerSlugs, want)
	}
	// Mesma gravação: relido do disco, b sumiu e a já tem os slugs.
	again := NewStore(st.path, nil)
	all, err := again.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, x := range all {
		switch x.ID {
		case "b":
			t.Fatal("o lote juntado continua gravado")
		case "a":
			if !slices.Equal(x.FormerSlugs, want) || x.Qty != 2 {
				t.Fatalf("gravado: qty %d, formerSlugs %v", x.Qty, x.FormerSlugs)
			}
		case "c", "d":
			if x.FormerSlugs != nil {
				t.Fatalf("lote fora da junção ganhou formerSlugs %v", x.FormerSlugs)
			}
		}
	}
}

func TestMergeOfTheSameCardAddsNoSlug(t *testing.T) {
	st := mergeStore(t)
	got, err := st.MergeKeepingSlugs([]string{"a", "c"}, pkmSlug)
	if err != nil {
		t.Fatal(err)
	}
	if got.FormerSlugs != nil {
		t.Fatalf("mesmo endereço, formerSlugs %v, want nil", got.FormerSlugs)
	}
}

func TestMergeWithoutSlugOfLeavesTheFieldAlone(t *testing.T) {
	st := mergeStore(t)
	got, err := st.Merge([]string{"a", "b"})
	if err != nil {
		t.Fatal(err)
	}
	if got.FormerSlugs != nil {
		t.Fatalf("Merge sem slugOf gravou formerSlugs %v", got.FormerSlugs)
	}
}
