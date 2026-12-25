package api

import (
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"opdeals/internal/kits"
	"opdeals/internal/packs"
	"opdeals/internal/trades"
)

// G1035, ajuste do CEO: o slug antigo vem do item antes da edição, e o kit ou
// o vínculo de embalagem que cita o SKU também recusa a troca. Dado inventado.

// O CEO: um PUT que muda o nome e o tipo juntos guarda o slug de antes da
// edição. O item antigo, gravado sem slug, é o caso em que o slug do item
// editado seria uma URL que nunca existiu.
func TestPutAccessoryKeepsTheSlugFromBeforeTheEdit(t *testing.T) {
	for _, legacy := range []bool{false, true} {
		s, op, acc := twoGameServer(t)
		item := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Deckbox Inventado","qty":2,"buyBRL":20,"status":"holding"}`)
		if legacy {
			taken, err := op.Take(func(x trades.Trade) bool { return x.ID == item.ID })
			if err != nil || len(taken) != 1 {
				t.Fatalf("take: %v %d", err, len(taken))
			}
			taken[0].Slug = ""
			if err := op.Append(taken); err != nil {
				t.Fatal(err)
			}
			if ledgerTrades(t, op)[item.ID].Slug != "" {
				t.Fatal("o item antigo não ficou sem slug")
			}
		}
		rec := putAccessory(t, s, "onepiece", item.ID, `{"kind":"accessory","name":"Deckbox Renomeado"}`)
		if rec.Code != http.StatusOK {
			t.Fatalf("legacy=%v: put status = %d: %s", legacy, rec.Code, rec.Body.String())
		}
		got, ok := ledgerTrades(t, acc)[item.ID]
		if !ok || got.Name != "Deckbox Renomeado" || got.Kind != trades.KindAccessory {
			t.Fatalf("legacy=%v: acessório = %+v %v", legacy, got, ok)
		}
		if want := []string{"onepiece-deckbox-inventado"}; !slices.Equal(got.FormerSlugs, want) {
			t.Fatalf("legacy=%v: formerSlugs = %v, queria %v", legacy, got.FormerSlugs, want)
		}
	}
}

// moveToAccessories grava o slug que recebe, não o do item já editado.
func TestMoveToAccessoriesStoresTheSlugItIsGiven(t *testing.T) {
	s, _, acc := twoGameServer(t)
	item := createTrade(t, s, "onepiece", `{"kind":"accessory","name":"Sleeve Novo","qty":1,"buyBRL":5,"status":"holding"}`)
	if _, ok := ledgerTrades(t, acc)[item.ID]; ok {
		// O create já manda acessório para o estoque compartilhado; aqui o
		// item precisa estar no jogo, como fica no meio do PUT.
		taken, err := acc.Take(func(x trades.Trade) bool { return x.ID == item.ID })
		if err != nil || len(taken) != 1 {
			t.Fatalf("take: %v %d", err, len(taken))
		}
		if err := s.games["onepiece"].Trades.Append(taken); err != nil {
			t.Fatal(err)
		}
	}
	moved, err := s.moveToAccessories(s.games["onepiece"], item.ID, "onepiece-sleeve-antigo")
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"onepiece-sleeve-antigo"}; !slices.Equal(moved.FormerSlugs, want) {
		t.Fatalf("formerSlugs = %v, queria %v", moved.FormerSlugs, want)
	}
}

func TestPutAccessoryRefusesAKitOrAPackLink(t *testing.T) {
	cases := []struct {
		name   string
		setup  func(t *testing.T, s *Server, sku string)
		reason string
	}{
		{"kit no ar", func(t *testing.T, s *Server, sku string) {
			addKit(t, s, kits.Kit{BaseSKU: sku, Units: 2, AskBRL: 50, Listed: true})
		}, "kit montado"},
		{"kit fora do ar", func(t *testing.T, s *Server, sku string) {
			addKit(t, s, kits.Kit{BaseSKU: sku, Units: 3, AskBRL: 70})
		}, "kit montado"},
		{"caixa do vínculo", func(t *testing.T, s *Server, sku string) {
			addLink(t, s, packs.Link{Game: "onepiece", ParentSKU: sku, ChildSKU: "sealed|onepiece|booster inventado|||", Units: 24})
		}, "caixa de um vínculo de embalagem"},
		{"conteúdo do vínculo", func(t *testing.T, s *Server, sku string) {
			addLink(t, s, packs.Link{Game: "onepiece", ParentSKU: "sealed|onepiece|caixa inventada|||", ChildSKU: sku, Units: 12})
		}, "dentro de um vínculo de embalagem"},
	}
	for _, c := range cases {
		s, op, acc := twoGameServer(t)
		withLinkStores(t, s)
		item := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Deckbox Inventado","qty":4,"buyBRL":20,"status":"holding"}`)
		c.setup(t, s, trades.SKU("onepiece", item))
		rec := putAccessory(t, s, "onepiece", item.ID, `{"kind":"accessory"}`)
		if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), c.reason) {
			t.Fatalf("%s: status = %d: %s", c.name, rec.Code, rec.Body.String())
		}
		assertStayed(t, op, acc, item)
	}
}

// Kit de outro produto e vínculo de outro jogo não seguram este item.
func TestPutAccessoryIgnoresLinksOfOtherItems(t *testing.T) {
	s, _, acc := twoGameServer(t)
	withLinkStores(t, s)
	item := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Deckbox Inventado","qty":4,"buyBRL":20,"status":"holding"}`)
	sku := trades.SKU("onepiece", item)
	addKit(t, s, kits.Kit{BaseSKU: "sealed|onepiece|outro produto|||", Units: 2, AskBRL: 50, Listed: true})
	addLink(t, s, packs.Link{Game: "pokemon", ParentSKU: sku, ChildSKU: "sealed|pokemon|booster inventado|||", Units: 24})
	addLink(t, s, packs.Link{Game: "pokemon", ParentSKU: "sealed|pokemon|caixa inventada|||", ChildSKU: sku, Units: 12})
	rec := putAccessory(t, s, "onepiece", item.ID, `{"kind":"accessory"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("put status = %d: %s", rec.Code, rec.Body.String())
	}
	if _, ok := ledgerTrades(t, acc)[item.ID]; !ok {
		t.Fatal("o item não foi para os acessórios")
	}
}

func TestPutAccessoryFailsClosedWhenKitsCannotBeRead(t *testing.T) {
	for _, broke := range []string{"kits", "packs"} {
		s, op, acc := twoGameServer(t)
		withLinkStores(t, s)
		dir := filepath.Join(t.TempDir(), broke+".json")
		if err := os.Mkdir(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		if broke == "kits" {
			s.Kits = kits.NewStore(dir)
		} else {
			s.Packs = packs.NewStore(dir)
		}
		item := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Deckbox Inventado","qty":4,"buyBRL":20,"status":"holding"}`)
		rec := putAccessory(t, s, "onepiece", item.ID, `{"kind":"accessory"}`)
		if rec.Code != http.StatusInternalServerError {
			t.Fatalf("%s quebrado: status = %d: %s", broke, rec.Code, rec.Body.String())
		}
		assertStayed(t, op, acc, item)
	}
}

func withLinkStores(t *testing.T, s *Server) {
	t.Helper()
	s.Kits = kits.NewStore(filepath.Join(t.TempDir(), "kits.json"))
	s.Packs = packs.NewStore(filepath.Join(t.TempDir(), "packs.json"))
}

func addKit(t *testing.T, s *Server, k kits.Kit) {
	t.Helper()
	if _, err := s.Kits.Add(k); err != nil {
		t.Fatal(err)
	}
}

func addLink(t *testing.T, s *Server, l packs.Link) {
	t.Helper()
	if _, err := s.Packs.Add(l); err != nil {
		t.Fatal(err)
	}
}
