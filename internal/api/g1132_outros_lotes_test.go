package api

import (
	"net/http"
	"testing"
	"time"

	"opdeals/internal/packs"
	"opdeals/internal/trades"
)

// G1132: com outro lote em estoque no código velho, o produto segue no site.
// O preço de ação segue a regra do kit, da capa e do pop-up: não avisa, e a
// linha dos outros lotes pede a confirmação. O vínculo do lado pai avisa
// sempre: o conteúdo virtual sai lote a lote (packs.Expand), e as unidades
// deste lote somem do site mesmo com outro lote. Dado inventado.

const g1132OtherBox = `{"kind":"sealed","name":"Caixa Inventada","set":"SEALED","qty":3,"buyBRL":90,"status":"holding"}`

func g1132PriceAction(t *testing.T, sku string) {
	t.Helper()
	oldActions, oldNow := priceActions, priceActionNow
	t.Cleanup(func() { priceActions, priceActionNow = oldActions, oldNow })
	now := time.Date(2026, 12, 20, 12, 0, 0, 0, saoPaulo)
	priceActionNow = func() time.Time { return now }
	priceActions = []priceAction{{SKU: sku, Pix: 49.9, Card: 54.89, Until: now.Add(time.Hour)}}
}

func TestG1132PriceActionFollowsOtherLots(t *testing.T) {
	for _, tc := range []struct {
		name  string
		other string
		warn  bool
	}{
		{"sozinho", "", true},
		{"outro lote vendido", `{"kind":"sealed","name":"Caixa Inventada","set":"SEALED","qty":1,"buyBRL":90,"status":"sold","sellPrice":120}`, true},
		{"outro lote em estoque", g1132OtherBox, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, op, _, _ := g332Server(t)
			item := createTrade(t, s, "onepiece", g332Box)
			sku := trades.SKU("onepiece", item)
			if _, err := op.SetListings(map[string]trades.Listing{item.ID: {AskBRL: 55.9, Listed: true}}); err != nil {
				t.Fatal(err)
			}
			if tc.other != "" {
				createTrade(t, s, "onepiece", tc.other)
			}
			g1132PriceAction(t, sku)

			rec, c := g332Put(t, s, "onepiece", item.ID, `{"name":"Caixa Renomeada"}`)
			if rec.Code != http.StatusConflict {
				t.Fatalf("status = %d: %s", rec.Code, rec.Body)
			}
			if got := c.Warnings.PriceAction != nil; got != tc.warn {
				t.Fatalf("preço de ação = %+v, quer aviso = %v", c.Warnings.PriceAction, tc.warn)
			}
			if tc.warn && *c.Warnings.PriceAction != (renamePrice{Action: 49.9, Panel: 55.9}) {
				t.Fatalf("preço de ação = %+v", c.Warnings.PriceAction)
			}
			if !tc.warn && (c.Warnings.OtherLots == nil || *c.Warnings.OtherLots != (renameOtherLots{Lots: 1, Units: 3})) {
				t.Fatalf("outros lotes = %+v", c.Warnings.OtherLots)
			}
			if g332Name(t, op, item.ID) != "Caixa Inventada" {
				t.Fatal("gravou sem confirmar")
			}
		})
	}
}

func TestG1132PackParentWarnsWithOtherLots(t *testing.T) {
	for _, tc := range []struct {
		name   string
		other  string
		others bool
	}{
		{"sozinho", "", false},
		{"outro lote vendido", `{"kind":"sealed","name":"Caixa Inventada","set":"SEALED","qty":0,"buyBRL":100,"status":"sold"}`, false},
		{"outro lote em estoque", g1132OtherBox, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, op, _, _ := g332Server(t)
			box := createTrade(t, s, "onepiece", g332Box)
			booster := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Booster Inventado","set":"SEALED","qty":0,"buyBRL":5,"status":"sold"}`)
			addLink(t, s, packs.Link{Game: "onepiece", ParentSKU: trades.SKU("onepiece", box), ChildSKU: trades.SKU("onepiece", booster), Units: 24})
			if tc.other != "" {
				createTrade(t, s, "onepiece", tc.other)
			}

			rec, c := g332Put(t, s, "onepiece", box.ID, `{"name":"Caixa Renomeada"}`)
			if rec.Code != http.StatusConflict {
				t.Fatalf("status = %d: %s", rec.Code, rec.Body)
			}
			if c.Warnings.PackParent == nil || *c.Warnings.PackParent != (renamePackParent{Units: 48, Child: "Booster Inventado"}) {
				t.Fatalf("embalagem = %+v", c.Warnings.PackParent)
			}
			if tc.others && (c.Warnings.OtherLots == nil || *c.Warnings.OtherLots != (renameOtherLots{Lots: 1, Units: 3})) {
				t.Fatalf("outros lotes = %+v", c.Warnings.OtherLots)
			}
			if !tc.others && c.Warnings.OtherLots != nil {
				t.Fatalf("outros lotes = %+v", c.Warnings.OtherLots)
			}
			if g332Name(t, op, box.ID) != "Caixa Inventada" {
				t.Fatal("gravou sem confirmar")
			}
		})
	}
}

// Com outro lote em estoque, a troca confirmada grava, como antes.
func TestG1132ConfirmedRenameWithOtherLotsSaves(t *testing.T) {
	s, op, _, _ := g332Server(t)
	box := createTrade(t, s, "onepiece", g332Box)
	sku := trades.SKU("onepiece", box)
	if _, err := op.SetListings(map[string]trades.Listing{box.ID: {AskBRL: 55.9, Listed: true}}); err != nil {
		t.Fatal(err)
	}
	booster := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Booster Inventado","set":"SEALED","qty":0,"buyBRL":5,"status":"sold"}`)
	addLink(t, s, packs.Link{Game: "onepiece", ParentSKU: sku, ChildSKU: trades.SKU("onepiece", booster), Units: 24})
	createTrade(t, s, "onepiece", g1132OtherBox)
	g1132PriceAction(t, sku)

	if rec, _ := g332Put(t, s, "onepiece", box.ID, `{"name":"Caixa Renomeada","confirmRename":true}`); rec.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", rec.Code, rec.Body)
	}
	if g332Name(t, op, box.ID) != "Caixa Renomeada" {
		t.Fatal("não gravou")
	}
}

func g1132BoosterStock(t *testing.T, s *Server, op *trades.Store, sku string) int {
	t.Helper()
	all, err := op.List()
	if err != nil {
		t.Fatal(err)
	}
	stock, _, err := s.expandStock("onepiece", all)
	if err != nil {
		t.Fatal(err)
	}
	n := 0
	for _, tr := range stock {
		if tr.Status == "holding" && trades.SKU("onepiece", tr) == sku {
			n += tr.Qty
		}
	}
	return n
}

// O aviso do vínculo é verdadeiro com outro lote: confirmada a troca, as 48
// un de booster deste lote saem do site e ficam só as 72 do outro lote.
func TestG1132ConfirmedRenameDropsThisLotsPackUnits(t *testing.T) {
	s, op, _, _ := g332Server(t)
	box := createTrade(t, s, "onepiece", g332Box)
	booster := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Booster Inventado","set":"SEALED","qty":0,"buyBRL":5,"status":"sold"}`)
	boosterSKU := trades.SKU("onepiece", booster)
	addLink(t, s, packs.Link{Game: "onepiece", ParentSKU: trades.SKU("onepiece", box), ChildSKU: boosterSKU, Units: 24})
	createTrade(t, s, "onepiece", g1132OtherBox)

	if got := g1132BoosterStock(t, s, op, boosterSKU); got != 120 {
		t.Fatalf("booster antes = %d, quer 120", got)
	}
	rec, c := g332Put(t, s, "onepiece", box.ID, `{"name":"Caixa Renomeada"}`)
	if rec.Code != http.StatusConflict || c.Warnings.PackParent == nil || c.Warnings.PackParent.Units != 48 {
		t.Fatalf("status = %d, embalagem = %+v", rec.Code, c.Warnings.PackParent)
	}
	if rec, _ := g332Put(t, s, "onepiece", box.ID, `{"name":"Caixa Renomeada","confirmRename":true}`); rec.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", rec.Code, rec.Body)
	}
	if got := g1132BoosterStock(t, s, op, boosterSKU); got != 72 {
		t.Fatalf("booster depois = %d, quer 72", got)
	}
}
