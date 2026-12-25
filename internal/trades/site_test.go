package trades

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// G1024: siteChangedAt só anda quando muda algo que o site mostra. Lotes
// inventados; nenhum arquivo de estoque real.

var siteOld = time.Date(2026, 11, 1, 12, 0, 0, 0, time.UTC)

func siteLot(id string) Trade {
	return Trade{ID: id, Kind: "sealed", Name: "Booster Teste", Number: "OP01-TST", Set: "SEALED",
		Qty: 3, BuyBRL: 20, AskBRL: 35, Listed: true, ImageURL: "https://exemplo.test/a.jpg",
		Status: "holding", CreatedAt: siteOld, UpdatedAt: siteOld, SiteChangedAt: siteOld}
}

func siteStore(t *testing.T, lots ...Trade) *Store {
	t.Helper()
	st := NewStore(filepath.Join(t.TempDir(), "trades.json"), nil)
	if err := st.Append(lots); err != nil {
		t.Fatal(err)
	}
	return st
}

func siteLotByID(t *testing.T, st *Store, id string) Trade {
	t.Helper()
	all, err := st.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, x := range all {
		if x.ID == id {
			return x
		}
	}
	t.Fatalf("lote %s sumiu", id)
	return Trade{}
}

// Condição 1 do CEO: cada uma das 9 mudanças visíveis grava a data.
func TestSiteChangedAtMoves(t *testing.T) {
	ask := func(st *Store) []Trade {
		if _, err := st.SetListings(map[string]Listing{"a": {AskBRL: 39.9, Listed: true, ImageURL: "https://exemplo.test/a.jpg"}}); err != nil {
			t.Fatal(err)
		}
		return []Trade{siteLotByID(t, st, "a")}
	}
	card := func(st *Store) []Trade {
		v := 41.0
		if _, err := st.SetListings(map[string]Listing{"a": {AskBRL: 35, CardBRL: &v, Listed: true, ImageURL: "https://exemplo.test/a.jpg"}}); err != nil {
			t.Fatal(err)
		}
		return []Trade{siteLotByID(t, st, "a")}
	}
	update := func(mut func(*Trade)) func(*Store) []Trade {
		return func(st *Store) []Trade {
			got, err := st.Update("a", mut)
			if err != nil {
				t.Fatal(err)
			}
			return []Trade{got}
		}
	}
	cases := []struct {
		name string
		lots []Trade
		do   func(*Store) []Trade
	}{
		{"preço", nil, ask},
		{"preço no cartão", nil, card},
		{"à venda", nil, func(st *Store) []Trade {
			if _, err := st.SetListings(map[string]Listing{"a": {AskBRL: 35, Listed: false, ImageURL: "https://exemplo.test/a.jpg"}}); err != nil {
				t.Fatal(err)
			}
			return []Trade{siteLotByID(t, st, "a")}
		}},
		{"quantidade", nil, update(func(x *Trade) { x.Qty = 5 })},
		{"venda de parte: o lote e a venda", nil, func(st *Store) []Trade {
			sold, err := st.Sell("a", Sale{Qty: 1, SellPrice: 35, SellCurrency: "BRL", SellDate: "2026-12-01", Buyer: "Cliente Teste"})
			if err != nil {
				t.Fatal(err)
			}
			return []Trade{siteLotByID(t, st, "a"), sold}
		}},
		{"venda do lote todo", nil, func(st *Store) []Trade {
			sold, err := st.Sell("a", Sale{Qty: 3, SellPrice: 99, SellCurrency: "BRL", SellDate: "2026-12-01"})
			if err != nil {
				t.Fatal(err)
			}
			return []Trade{sold}
		}},
		{"desfazer venda: volta ao lote", []Trade{func() Trade {
			s := siteLot("s")
			s.Qty, s.Status, s.SellPrice, s.SellDate, s.SplitFrom = 1, "sold", 35, "2026-11-02", "a"
			return s
		}()}, func(st *Store) []Trade {
			u, err := st.Unsell("s")
			if err != nil {
				t.Fatal(err)
			}
			return []Trade{u.Restored}
		}},
		{"desfazer venda: lote próprio", []Trade{func() Trade {
			s := siteLot("s")
			s.Qty, s.Status, s.SellPrice, s.SellDate, s.SplitFrom = 1, "sold", 35, "2026-11-02", "sumiu"
			return s
		}()}, func(st *Store) []Trade {
			u, err := st.Unsell("s")
			if err != nil {
				t.Fatal(err)
			}
			return []Trade{u.Restored}
		}},
		{"juntar", []Trade{siteLot("b")}, func(st *Store) []Trade {
			got, err := st.Merge([]string{"a", "b"})
			if err != nil {
				t.Fatal(err)
			}
			return []Trade{got}
		}},
		{"abrir embalagem: a caixa e o booster novo", []Trade{func() Trade {
			b := siteLot("box")
			b.Name, b.Number, b.Qty, b.BuyBRL = "Caixa Teste", "OP01-BOX", 2, 480
			return b
		}()}, func(st *Store) []Trade {
			child, err := st.Open("box", 1, 24, Trade{Kind: "sealed", Name: "Booster Novo", Number: "OP01-NEW"})
			if err != nil {
				t.Fatal(err)
			}
			return []Trade{siteLotByID(t, st, "box"), child}
		}},
		{"abrir embalagem: soma no booster que já existe", []Trade{func() Trade {
			b := siteLot("box")
			b.Name, b.Number, b.Qty, b.BuyBRL = "Caixa Teste", "OP01-BOX", 1, 480
			return b
		}()}, func(st *Store) []Trade {
			child, err := st.Open("box", 1, 24, siteLot("modelo"))
			if err != nil {
				t.Fatal(err)
			}
			if child.ID != "a" {
				t.Fatalf("abriu num lote novo %s, esperava somar no a", child.ID)
			}
			return []Trade{child}
		}},
		{"foto", nil, update(func(x *Trade) { x.ImageURL = "https://exemplo.test/b.jpg" })},
		{"nome", nil, update(func(x *Trade) { x.Name = "Booster Teste Novo" })},
		// M13, M14 e M15 da QA: destaque, data de envio e GTIN também aparecem
		// no site. Só o campo muda; o resto do Listing fica igual ao do lote.
		{"destaque", nil, func(st *Store) []Trade {
			if _, err := st.SetListings(map[string]Listing{"a": {AskBRL: 35, Listed: true, ImageURL: "https://exemplo.test/a.jpg", Featured: true}}); err != nil {
				t.Fatal(err)
			}
			return []Trade{siteLotByID(t, st, "a")}
		}},
		{"data de envio", nil, func(st *Store) []Trade {
			ships := "2027-01-15"
			if _, err := st.SetListings(map[string]Listing{"a": {AskBRL: 35, Listed: true, ImageURL: "https://exemplo.test/a.jpg", ShipsFrom: &ships}}); err != nil {
				t.Fatal(err)
			}
			return []Trade{siteLotByID(t, st, "a")}
		}},
		{"GTIN", nil, update(func(x *Trade) { x.GTIN = "7890000000017" })},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			start := time.Now()
			st := siteStore(t, append([]Trade{siteLot("a")}, c.lots...)...)
			for _, got := range c.do(st) {
				if got.SiteChangedAt.Before(start) || got.SiteChangedAt.After(time.Now()) {
					t.Errorf("%s (%s): siteChangedAt %s, esperava agora", c.name, got.ID, got.SiteChangedAt)
				}
				if on := siteLotByID(t, st, got.ID); !on.SiteChangedAt.Equal(got.SiteChangedAt) {
					t.Errorf("%s (%s): gravado %s, devolvido %s", c.name, got.ID, on.SiteChangedAt, got.SiteChangedAt)
				}
			}
		})
	}
}

// Condição 1 do CEO: a flag da Liga, o entregue, as notas e o preço de compra
// não mexem na data. Nem o frete da compra, nem gravar os mesmos valores.
func TestSiteChangedAtStays(t *testing.T) {
	update := func(mut func(*Trade)) func(*Store) {
		return func(st *Store) {
			if _, err := st.Update("a", mut); err != nil {
				t.Fatal(err)
			}
		}
	}
	cases := []struct {
		name string
		do   func(*Store)
	}{
		{"flag da Liga ligada", func(st *Store) {
			if _, err := st.SetLigaState(map[string]LigaState{"a": {Listed: true, Qty: 3, PriceBRL: 30}}); err != nil {
				t.Fatal(err)
			}
		}},
		{"flag da Liga desligada", func(st *Store) {
			if _, err := st.SetLigaState(map[string]LigaState{"a": {}}); err != nil {
				t.Fatal(err)
			}
		}},
		{"entregue em lote", func(st *Store) {
			if _, err := st.MarkDelivered(func(x Trade) bool { return x.ID == "a" }); err != nil {
				t.Fatal(err)
			}
		}},
		{"entregue na edição", update(func(x *Trade) { x.Delivered = true })},
		{"notas", update(func(x *Trade) { x.Notes = "nota interna" })},
		{"preço de compra", update(func(x *Trade) { x.BuyBRL = 25 })},
		{"Liga pela edição", update(func(x *Trade) { x.LigaListed, x.LigaQty, x.LigaPriceBRL = true, 2, 30 })},
		{"frete da compra", func(st *Store) {
			if _, err := st.SetOrderShipping(map[string]float64{"a": 4.5}); err != nil {
				t.Fatal(err)
			}
			update(func(x *Trade) { x.ShippingBRL = 3 })(st)
		}},
		{"vitrine com os mesmos valores", func(st *Store) {
			if _, err := st.SetListings(map[string]Listing{"a": {AskBRL: 35, Listed: true, ImageURL: "https://exemplo.test/a.jpg"}}); err != nil {
				t.Fatal(err)
			}
		}},
		{"edição sem mudança", update(func(*Trade) {})},
		{"data mandada pelo painel", update(func(x *Trade) { x.SiteChangedAt = time.Now().Add(48 * time.Hour) })},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			st := siteStore(t, siteLot("a"))
			c.do(st)
			if got := siteLotByID(t, st, "a"); !got.SiteChangedAt.Equal(siteOld) {
				t.Errorf("%s mexeu na data: %s, esperava %s", c.name, got.SiteChangedAt, siteOld)
			}
		})
	}
}

// Sem preenchimento: lote novo e lote antigo ficam sem o campo, e o arquivo
// não grava a chave vazia.
func TestSiteChangedAtNoBackfill(t *testing.T) {
	st := newTestStore(t)
	got, err := st.Add(Trade{Name: "Booster Teste", Number: "OP01-TST", Qty: 1, SiteChangedAt: time.Now()})
	if err != nil {
		t.Fatal(err)
	}
	if !got.SiteChangedAt.IsZero() {
		t.Fatalf("Add aceitou siteChangedAt do corpo: %s", got.SiteChangedAt)
	}
	legacy := siteLot("old")
	legacy.SiteChangedAt = time.Time{}
	if err := st.Append([]Trade{legacy}); err != nil {
		t.Fatal(err)
	}
	if _, err := st.Update("old", func(x *Trade) { x.Notes = "só nota" }); err != nil {
		t.Fatal(err)
	}
	all, err := st.List()
	if err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(all)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(raw), "siteChangedAt") {
		t.Fatalf("gravou siteChangedAt sem mudança no site: %s", raw)
	}
}
