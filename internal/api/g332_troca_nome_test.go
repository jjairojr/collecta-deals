package api

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"opdeals/internal/kits"
	"opdeals/internal/logx"
	"opdeals/internal/orders"
	"opdeals/internal/packs"
	"opdeals/internal/trades"
	"opdeals/internal/vitrine"
)

// G332: trocar o código do lote (nome, número, variante, condição) confere
// antes de gravar. Pedido e carrinho param; o resto pede confirmação. Dado
// inventado.

const g332Box = `{"kind":"sealed","name":"Caixa Inventada","set":"SEALED","qty":2,"buyBRL":100,"status":"holding"}`

func g332Server(t *testing.T) (*Server, *trades.Store, *trades.Store, *orders.Store) {
	t.Helper()
	s, op, acc := twoGameServer(t)
	withLinkStores(t, s)
	s.Vitrine = vitrine.NewStore(filepath.Join(t.TempDir(), "vitrine.json"))
	return s, op, acc, withOrders(t, s)
}

func g332Put(t *testing.T, s *Server, gameID, id, body string) (*g332Resp, renameCheck) {
	t.Helper()
	rec := putAccessory(t, s, gameID, id, body)
	var c renameCheck
	if rec.Code == http.StatusConflict {
		if err := json.Unmarshal(rec.Body.Bytes(), &c); err != nil {
			t.Fatalf("409 sem JSON: %s", rec.Body.String())
		}
		if !c.RenameCheck {
			t.Fatalf("409 sem a marca renameCheck: %s", rec.Body.String())
		}
	}
	return &g332Resp{Code: rec.Code, Body: rec.Body.String()}, c
}

type g332Resp struct {
	Code int
	Body string
}

func g332Name(t *testing.T, st *trades.Store, id string) string {
	t.Helper()
	return ledgerTrades(t, st)[id].Name
}

func g332Line(sku string) orders.Line {
	return orders.Line{SKU: sku, Game: "onepiece", Kind: "sealed", Name: "Caixa Inventada", Qty: 1, UnitBRL: 100}
}

func TestG332EachBlockStopsTheRenameAndSavesNothing(t *testing.T) {
	for _, tc := range []struct {
		name  string
		mut   func(*orders.Order)
		field func(renameBlocks) []renameOrder
	}{
		{"esperando pagamento", nil, func(b renameBlocks) []renameOrder { return b.Pending }},
		{"pago", func(o *orders.Order) { o.Status = orders.StatusPaid }, func(b renameBlocks) []renameOrder { return b.Paid }},
		{"cofre", func(o *orders.Order) { o.Status = orders.StatusVault }, func(b renameBlocks) []renameOrder { return b.Paid }},
		{"sem estoque", func(o *orders.Order) { o.Status = orders.StatusOversold }, func(b renameBlocks) []renameOrder { return b.NoStock }},
		{"baixa pendente", func(o *orders.Order) { o.StockPending = &orders.StockPending{PaymentID: 1} }, func(b renameBlocks) []renameOrder { return b.NoStock }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, op, _, ords := g332Server(t)
			item := createTrade(t, s, "onepiece", g332Box)
			sku := trades.SKU("onepiece", item)
			addOrder(t, ords, g332Line(sku), tc.mut)
			// Outro pedido, de outro produto, fica de fora.
			addOrder(t, ords, g332Line("sealed|onepiece|outra coisa|||"), nil)

			rec, c := g332Put(t, s, "onepiece", item.ID, `{"name":"Caixa Renomeada","confirmRename":true,"notes":"junto"}`)
			if rec.Code != http.StatusConflict {
				t.Fatalf("status = %d: %s", rec.Code, rec.Body)
			}
			got := tc.field(c.Blocks)
			if len(got) != 1 || got[0].Number != 1 || got[0].ID == "" {
				t.Fatalf("pedidos = %+v, queria só o #1: %s", got, rec.Body)
			}
			if c.OldSKU != sku || c.NewSKU != "sealed|onepiece|caixa renomeada|||" {
				t.Fatalf("códigos = %q -> %q", c.OldSKU, c.NewSKU)
			}
			after := ledgerTrades(t, op)[item.ID]
			if after.Name != "Caixa Inventada" || after.Notes != "" {
				t.Fatalf("gravou com bloqueio: %+v", after)
			}
		})
	}
}

func TestG332FinishedOrdersDoNotBlock(t *testing.T) {
	s, op, _, ords := g332Server(t)
	item := createTrade(t, s, "onepiece", g332Box)
	sku := trades.SKU("onepiece", item)
	for _, st := range []orders.Status{orders.StatusShipped, orders.StatusDelivered, orders.StatusCancelled, orders.StatusRefunded} {
		addOrder(t, ords, g332Line(sku), func(o *orders.Order) { o.Status = st })
	}
	// Pendente vencido também não segura.
	addOrder(t, ords, g332Line(sku), func(o *orders.Order) { o.ExpiresAt = time.Now().Add(-time.Minute) })
	if rec, _ := g332Put(t, s, "onepiece", item.ID, `{"name":"Caixa Renomeada"}`); rec.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", rec.Code, rec.Body)
	}
	if g332Name(t, op, item.ID) != "Caixa Renomeada" {
		t.Fatal("o nome não mudou")
	}
}

func TestG332HeldCardRefusalIsACartWithItsHour(t *testing.T) {
	s, op, _, ords := g332Server(t)
	item := createTrade(t, s, "onepiece", g332Box)
	sku := trades.SKU("onepiece", item)
	first := time.Now().Add(30 * time.Minute).Truncate(time.Second)
	last := time.Now().Add(90 * time.Minute).Truncate(time.Second)
	for _, at := range []time.Time{last, first} {
		addOrder(t, ords, g332Line(sku), func(o *orders.Order) {
			o.Status = orders.StatusFailed
			o.MP.HeldAfterRefusal = true
			o.ExpiresAt = at
		})
	}
	rec, c := g332Put(t, s, "onepiece", item.ID, `{"name":"Caixa Renomeada"}`)
	if rec.Code != http.StatusConflict || c.Blocks.Carts != 2 || len(c.Blocks.Pending) != 0 {
		t.Fatalf("status = %d, blocks = %+v", rec.Code, c.Blocks)
	}
	if c.Blocks.CartsUntil == nil || !c.Blocks.CartsUntil.Equal(last) {
		t.Fatalf("cartsUntil = %v, queria a última, %v", c.Blocks.CartsUntil, last)
	}
	if g332Name(t, op, item.ID) != "Caixa Inventada" {
		t.Fatal("gravou com carrinho")
	}
}

// A caixa renomeada é a embalagem: o carrinho do booster que vem dela segura a
// caixa pelo vínculo, sem linha com o código da caixa.
func TestG332CartThroughThePackBlocks(t *testing.T) {
	s, op, _, ords := g332Server(t)
	item := createTrade(t, s, "onepiece", g332Box)
	booster := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Booster Inventado","set":"SEALED","qty":0,"buyBRL":5,"status":"sold"}`)
	boosterSKU := trades.SKU("onepiece", booster)
	addLink(t, s, packs.Link{Game: "onepiece", ParentSKU: trades.SKU("onepiece", item), ChildSKU: boosterSKU, Units: 24})
	addOrder(t, ords, orders.Line{SKU: boosterSKU, Game: "onepiece", Kind: "sealed", Name: "Booster Inventado", Qty: 3, UnitBRL: 10}, nil)

	rec, c := g332Put(t, s, "onepiece", item.ID, `{"name":"Caixa Renomeada","confirmRename":true}`)
	if rec.Code != http.StatusConflict || c.Blocks.Carts != 1 || len(c.Blocks.Pending) != 0 {
		t.Fatalf("status = %d, blocks = %+v: %s", rec.Code, c.Blocks, rec.Body)
	}
	if g332Name(t, op, item.ID) != "Caixa Inventada" {
		t.Fatal("gravou com carrinho pelo vínculo")
	}
}

func TestG332WarningsAskAndConfirmSaves(t *testing.T) {
	s, op, _, _ := g332Server(t)
	item := createTrade(t, s, "onepiece", g332Box)
	sku := trades.SKU("onepiece", item)
	addKit(t, s, kits.Kit{BaseSKU: sku, Units: 5, AskBRL: 400, Listed: true})
	addKit(t, s, kits.Kit{BaseSKU: sku, Units: 2, AskBRL: 190, Listed: true})
	addKit(t, s, kits.Kit{BaseSKU: sku, Units: 10, AskBRL: 900}) // fora do ar

	rec, c := g332Put(t, s, "onepiece", item.ID, `{"name":"Caixa Renomeada","notes":"junto"}`)
	if rec.Code != http.StatusConflict || c.blocked() {
		t.Fatalf("status = %d, check = %+v", rec.Code, c)
	}
	if !slices.Equal(c.Warnings.Kits, []int{2, 5}) {
		t.Fatalf("kits = %v, queria [2 5]", c.Warnings.Kits)
	}
	if after := ledgerTrades(t, op)[item.ID]; after.Name != "Caixa Inventada" || after.Notes != "" {
		t.Fatalf("gravou sem confirmar: %+v", after)
	}

	for _, no := range []string{`false`, `"true"`, `1`} {
		if rec, _ := g332Put(t, s, "onepiece", item.ID, `{"name":"Caixa Renomeada","confirmRename":`+no+`}`); rec.Code != http.StatusConflict {
			t.Fatalf("confirmRename %s: status = %d", no, rec.Code)
		}
	}

	rec, _ = g332Put(t, s, "onepiece", item.ID, `{"name":"Caixa Renomeada","notes":"junto","confirmRename":true}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("confirmado: status = %d: %s", rec.Code, rec.Body)
	}
	after := ledgerTrades(t, op)[item.ID]
	if after.Name != "Caixa Renomeada" || after.Notes != "junto" || after.Qty != 2 {
		t.Fatalf("depois de confirmar: %+v", after)
	}
	// Nada muda nos kits: o aviso só lê.
	all, err := s.Kits.List()
	if err != nil || len(all) != 3 || all[0].BaseSKU != sku {
		t.Fatalf("kits mudaram: %+v %v", all, err)
	}
}

// Nota do CEO na #609: confirmRename false (ou qualquer valor que não seja
// true) não troca nada e devolve a mesma conferência, para o painel perguntar
// de novo.
func TestG332ConfirmFalseAsksAgain(t *testing.T) {
	for _, no := range []string{`false`, `null`, `"true"`, `1`, `"sim"`, `{}`} {
		t.Run(no, func(t *testing.T) {
			s, op, _, _ := g332Server(t)
			item := createTrade(t, s, "onepiece", g332Box)
			sku := trades.SKU("onepiece", item)
			addKit(t, s, kits.Kit{BaseSKU: sku, Units: 5, AskBRL: 400, Listed: true})

			rec, c := g332Put(t, s, "onepiece", item.ID, `{"name":"Caixa Renomeada","notes":"junto","qty":3,"confirmRename":`+no+`}`)
			if rec.Code != http.StatusConflict {
				t.Fatalf("status = %d: %s", rec.Code, rec.Body)
			}
			if !c.RenameCheck || c.blocked() || !slices.Equal(c.Warnings.Kits, []int{5}) {
				t.Fatalf("não pediu confirmação de novo: %+v", c)
			}
			if c.OldSKU != sku || c.NewSKU != "sealed|onepiece|caixa renomeada|||" {
				t.Fatalf("códigos = %q -> %q", c.OldSKU, c.NewSKU)
			}
			after := ledgerTrades(t, op)[item.ID]
			if after.Name != "Caixa Inventada" || after.Notes != "" || after.Qty != 2 {
				t.Fatalf("gravou sem confirmar: %+v", after)
			}
		})
	}
}

func TestG332BlockWinsOverWarnings(t *testing.T) {
	s, op, _, ords := g332Server(t)
	item := createTrade(t, s, "onepiece", g332Box)
	sku := trades.SKU("onepiece", item)
	addKit(t, s, kits.Kit{BaseSKU: sku, Units: 5, AskBRL: 400, Listed: true})
	addOrder(t, ords, g332Line(sku), nil)
	rec, c := g332Put(t, s, "onepiece", item.ID, `{"name":"Caixa Renomeada","confirmRename":true}`)
	if rec.Code != http.StatusConflict || len(c.Blocks.Pending) != 1 || !slices.Equal(c.Warnings.Kits, []int{5}) {
		t.Fatalf("status = %d, check = %+v", rec.Code, c)
	}
	if g332Name(t, op, item.ID) != "Caixa Inventada" {
		t.Fatal("gravou com bloqueio e confirmação")
	}
}

// Corrida: o pedido nasce entre o aviso e o "Trocar mesmo assim". O PUT
// confirmado confere de novo e para.
func TestG332ConfirmChecksAgain(t *testing.T) {
	s, op, _, ords := g332Server(t)
	item := createTrade(t, s, "onepiece", g332Box)
	sku := trades.SKU("onepiece", item)
	addKit(t, s, kits.Kit{BaseSKU: sku, Units: 5, AskBRL: 400, Listed: true})
	if rec, c := g332Put(t, s, "onepiece", item.ID, `{"name":"Caixa Renomeada"}`); rec.Code != http.StatusConflict || c.blocked() {
		t.Fatalf("aviso: status = %d, %+v", rec.Code, c)
	}
	addOrder(t, ords, g332Line(sku), nil)
	rec, c := g332Put(t, s, "onepiece", item.ID, `{"name":"Caixa Renomeada","confirmRename":true}`)
	if rec.Code != http.StatusConflict || len(c.Blocks.Pending) != 1 {
		t.Fatalf("confirmado com pedido novo: status = %d, %+v", rec.Code, c)
	}
	if g332Name(t, op, item.ID) != "Caixa Inventada" {
		t.Fatal("gravou com o pedido que nasceu no meio")
	}
}

func TestG332SameCodeOpensNothing(t *testing.T) {
	s, op, _, ords := g332Server(t)
	item := createTrade(t, s, "onepiece", g332Box)
	sku := trades.SKU("onepiece", item)
	addKit(t, s, kits.Kit{BaseSKU: sku, Units: 5, AskBRL: 400, Listed: true})
	addOrder(t, ords, g332Line(sku), nil)
	// Preço, quantidade, foto e nome que só muda maiúscula e espaço: o código fica.
	for _, body := range []string{`{"buyBRL":120}`, `{"qty":3}`, `{"imageURL":"https://exemplo.invalid/x.jpg"}`, `{"name":"caixa  INVENTADA"}`, `{"set":"OP99"}`} {
		if rec, _ := g332Put(t, s, "onepiece", item.ID, body); rec.Code != http.StatusOK {
			t.Fatalf("%s: status = %d: %s", body, rec.Code, rec.Body)
		}
	}
	if g332Name(t, op, item.ID) != "caixa  INVENTADA" {
		t.Fatal("a edição sem troca de código não gravou")
	}
}

func TestG332EveryCodeFieldCounts(t *testing.T) {
	for _, body := range []string{`{"name":"Outra"}`, `{"number":"OP18"}`, `{"variant":"JP"}`, `{"condition":"Lacrado"}`} {
		s, op, _, ords := g332Server(t)
		item := createTrade(t, s, "onepiece", g332Box)
		addOrder(t, ords, g332Line(trades.SKU("onepiece", item)), nil)
		if rec, _ := g332Put(t, s, "onepiece", item.ID, body); rec.Code != http.StatusConflict {
			t.Fatalf("%s: status = %d", body, rec.Code)
		}
		if got := ledgerTrades(t, op)[item.ID]; got.Name != item.Name || got.Number != item.Number || got.Variant != item.Variant || got.Condition != item.Condition {
			t.Fatalf("%s: o lote mudou: %+v", body, got)
		}
	}
}

func TestG332OtherLotsKeepTheOldCodeOnSite(t *testing.T) {
	s, _, _, _ := g332Server(t)
	item := createTrade(t, s, "onepiece", g332Box)
	sku := trades.SKU("onepiece", item)
	createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Caixa Inventada","set":"SEALED","qty":3,"buyBRL":90,"status":"holding"}`)
	createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Caixa Inventada","set":"SEALED","qty":4,"buyBRL":90,"status":"holding"}`)
	createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Caixa Inventada","set":"SEALED","qty":1,"buyBRL":90,"status":"sold","sellPrice":120}`)
	addKit(t, s, kits.Kit{BaseSKU: sku, Units: 5, AskBRL: 400, Listed: true})
	g332Slides(t, s, sku)

	rec, c := g332Put(t, s, "onepiece", item.ID, `{"name":"Caixa Renomeada"}`)
	if rec.Code != http.StatusConflict {
		t.Fatalf("status = %d", rec.Code)
	}
	w := c.Warnings
	if w.OtherLots == nil || *w.OtherLots != (renameOtherLots{Lots: 2, Units: 7}) {
		t.Fatalf("outros lotes = %+v", w.OtherLots)
	}
	// O código velho segue no site pelos outros lotes: kit, capa e pop-up ficam.
	if len(w.Kits) != 0 || len(w.Slides) != 0 || w.Popup {
		t.Fatalf("avisou do que não sai do site: %+v", w)
	}
}

func TestG332SoldOtherLotsDoNotWarn(t *testing.T) {
	s, op, _, _ := g332Server(t)
	item := createTrade(t, s, "onepiece", g332Box)
	createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Caixa Inventada","set":"SEALED","qty":1,"buyBRL":90,"status":"sold","sellPrice":120}`)
	if rec, _ := g332Put(t, s, "onepiece", item.ID, `{"name":"Caixa Renomeada"}`); rec.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", rec.Code, rec.Body)
	}
	if g332Name(t, op, item.ID) != "Caixa Renomeada" {
		t.Fatal("não gravou")
	}
}

func g332Slides(t *testing.T, s *Server, sku string) {
	t.Helper()
	c := vitrine.Config{
		HeroSlides: []vitrine.HeroSlide{
			{Enabled: true, Kind: vitrine.SlideProduct, SKU: "sealed|onepiece|outra coisa|||"},
			{Enabled: true, Kind: vitrine.SlideProduct, SKU: sku},
			{Enabled: false, Kind: vitrine.SlideProduct, SKU: sku},
			{Enabled: true, Kind: vitrine.SlideProduct, SKU: kits.SKU(sku, 5)},
		},
		Popups: []vitrine.Popup{{Enabled: true, SKU: kits.SKU(sku, 5), Title: "Kit"}},
	}
	g332Vitrine(t, s, c)
}

func g332Vitrine(t *testing.T, s *Server, c vitrine.Config) {
	t.Helper()
	body, err := json.Marshal(c)
	if err != nil {
		t.Fatal(err)
	}
	// Grava direto: a validação da vitrine confere o produto, e aqui só importa o código.
	path := filepath.Join(t.TempDir(), "vitrine.json")
	if err := os.WriteFile(path, body, 0o644); err != nil {
		t.Fatal(err)
	}
	s.Vitrine = vitrine.NewStore(path)
}

func TestG332SlidesAndPopup(t *testing.T) {
	s, _, _, _ := g332Server(t)
	item := createTrade(t, s, "onepiece", g332Box)
	g332Slides(t, s, trades.SKU("onepiece", item))
	rec, c := g332Put(t, s, "onepiece", item.ID, `{"name":"Caixa Renomeada"}`)
	if rec.Code != http.StatusConflict || !slices.Equal(c.Warnings.Slides, []int{2, 4}) || !c.Warnings.Popup {
		t.Fatalf("status = %d, warnings = %+v", rec.Code, c.Warnings)
	}
	// Pop-up desligado não está no site.
	g332Vitrine(t, s, vitrine.Config{Popups: []vitrine.Popup{{Enabled: false, SKU: trades.SKU("onepiece", item), Title: "Caixa"}}})
	if rec, _ := g332Put(t, s, "onepiece", item.ID, `{"name":"Caixa Renomeada"}`); rec.Code != http.StatusOK {
		t.Fatalf("pop-up desligado: status = %d: %s", rec.Code, rec.Body)
	}
}

func TestG332PriceActionDrops(t *testing.T) {
	s, op, _, _ := g332Server(t)
	item := createTrade(t, s, "onepiece", g332Box)
	sku := trades.SKU("onepiece", item)
	if _, err := op.SetListings(map[string]trades.Listing{item.ID: {AskBRL: 55.9, Listed: true}}); err != nil {
		t.Fatal(err)
	}
	oldActions, oldNow := priceActions, priceActionNow
	t.Cleanup(func() { priceActions, priceActionNow = oldActions, oldNow })
	now := time.Date(2026, 12, 20, 12, 0, 0, 0, saoPaulo)
	priceActionNow = func() time.Time { return now }
	priceActions = []priceAction{{SKU: sku, Pix: 49.9, Card: 54.89, Until: now.Add(time.Hour)}}

	rec, c := g332Put(t, s, "onepiece", item.ID, `{"name":"Caixa Renomeada"}`)
	if rec.Code != http.StatusConflict || c.Warnings.PriceAction == nil || *c.Warnings.PriceAction != (renamePrice{Action: 49.9, Panel: 55.9}) {
		t.Fatalf("status = %d, preço = %+v", rec.Code, c.Warnings.PriceAction)
	}
	// Ação vencida: nada a avisar.
	now = now.Add(2 * time.Hour)
	if rec, _ := g332Put(t, s, "onepiece", item.ID, `{"name":"Caixa Renomeada"}`); rec.Code != http.StatusOK {
		t.Fatalf("ação vencida: status = %d: %s", rec.Code, rec.Body)
	}
}

func TestG332PackParentAndChild(t *testing.T) {
	s, op, _, _ := g332Server(t)
	box := createTrade(t, s, "onepiece", g332Box)
	booster := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Booster Inventado","set":"SEALED","qty":0,"buyBRL":5,"status":"sold"}`)
	caseLot := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Case Inventado","set":"SEALED","qty":1,"buyBRL":600,"status":"holding"}`)
	addLink(t, s, packs.Link{Game: "onepiece", ParentSKU: trades.SKU("onepiece", box), ChildSKU: trades.SKU("onepiece", booster), Units: 24})
	addLink(t, s, packs.Link{Game: "onepiece", ParentSKU: trades.SKU("onepiece", caseLot), ChildSKU: trades.SKU("onepiece", box), Units: 6})

	rec, c := g332Put(t, s, "onepiece", box.ID, `{"name":"Caixa Renomeada"}`)
	if rec.Code != http.StatusConflict {
		t.Fatalf("status = %d", rec.Code)
	}
	if p := c.Warnings.PackParent; p == nil || *p != (renamePackParent{Units: 48, Child: "Booster Inventado"}) {
		t.Fatalf("embalagem = %+v", p)
	}
	if p := c.Warnings.PackChild; p == nil || *p != (renamePackChild{Parent: "Case Inventado", PerUnit: 6, Units: 6}) {
		t.Fatalf("conteúdo = %+v", p)
	}

	// Com outro lote real da caixa, o conteúdo do case segue no site pelo modelo.
	createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Caixa Inventada","set":"SEALED","qty":0,"buyBRL":100,"status":"sold"}`)
	_, c = g332Put(t, s, "onepiece", box.ID, `{"name":"Caixa Renomeada"}`)
	if c.Warnings.PackChild != nil || c.Warnings.PackParent == nil {
		t.Fatalf("com outro lote: %+v", c.Warnings)
	}
	if g332Name(t, op, box.ID) != "Caixa Inventada" {
		t.Fatal("gravou sem confirmar")
	}
}

// Lote vendido não está no site: kit, capa e preço de ação não saem por ele.
func TestG332SoldLotSkipsSiteWarnings(t *testing.T) {
	s, op, _, _ := g332Server(t)
	item := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Caixa Inventada","set":"SEALED","qty":1,"buyBRL":100,"status":"sold","sellPrice":150}`)
	sku := trades.SKU("onepiece", item)
	addKit(t, s, kits.Kit{BaseSKU: sku, Units: 5, AskBRL: 400, Listed: true})
	g332Slides(t, s, sku)
	if _, err := op.SetListings(map[string]trades.Listing{item.ID: {AskBRL: 160, Listed: true}}); err != nil {
		t.Fatal(err)
	}
	oldActions, oldNow := priceActions, priceActionNow
	t.Cleanup(func() { priceActions, priceActionNow = oldActions, oldNow })
	now := time.Date(2026, 12, 20, 12, 0, 0, 0, saoPaulo)
	priceActionNow = func() time.Time { return now }
	priceActions = []priceAction{{SKU: sku, Pix: 149.9, Card: 159.9, Until: now.Add(time.Hour)}}
	booster := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Booster Inventado","set":"SEALED","qty":0,"buyBRL":5,"status":"sold"}`)
	addLink(t, s, packs.Link{Game: "onepiece", ParentSKU: sku, ChildSKU: trades.SKU("onepiece", booster), Units: 24})
	if rec, _ := g332Put(t, s, "onepiece", item.ID, `{"name":"Caixa Renomeada"}`); rec.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", rec.Code, rec.Body)
	}
	if g332Name(t, op, item.ID) != "Caixa Renomeada" {
		t.Fatal("não gravou")
	}
}

// Conteúdo de uma embalagem que não está em estoque: nada sai do site por ela.
func TestG332PackChildWithSoldParentDoesNotWarn(t *testing.T) {
	s, op, _, _ := g332Server(t)
	box := createTrade(t, s, "onepiece", g332Box)
	caseLot := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Case Inventado","set":"SEALED","qty":0,"buyBRL":600,"status":"sold"}`)
	addLink(t, s, packs.Link{Game: "onepiece", ParentSKU: trades.SKU("onepiece", caseLot), ChildSKU: trades.SKU("onepiece", box), Units: 6})
	if rec, _ := g332Put(t, s, "onepiece", box.ID, `{"name":"Caixa Renomeada"}`); rec.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", rec.Code, rec.Body)
	}
	if g332Name(t, op, box.ID) != "Caixa Renomeada" {
		t.Fatal("não gravou")
	}
}

func TestG332AccessoryUsesItsOwnCode(t *testing.T) {
	s, _, acc, ords := g332Server(t)
	item := createTrade(t, s, "onepiece", `{"kind":"accessory","name":"Sleeve Inventado","qty":3,"buyBRL":10,"status":"holding"}`)
	if _, ok := ledgerTrades(t, acc)[item.ID]; !ok {
		t.Fatal("o acessório não foi para o estoque dele")
	}
	sku := trades.SKU(accessoryGameID, item)
	addOrder(t, ords, orders.Line{SKU: sku, Game: accessoryGameID, Kind: "accessory", Name: "Sleeve Inventado", Qty: 1, UnitBRL: 20}, nil)
	rec, c := g332Put(t, s, "pokemon", item.ID, `{"name":"Sleeve Renomeado"}`)
	if rec.Code != http.StatusConflict || len(c.Blocks.Pending) != 1 || c.OldSKU != sku {
		t.Fatalf("status = %d, check = %+v", rec.Code, c)
	}
	if ledgerTrades(t, acc)[item.ID].Name != "Sleeve Inventado" {
		t.Fatal("gravou com pedido")
	}
}

func TestG332FailsClosedWhenALinkStoreBreaks(t *testing.T) {
	for _, broke := range []string{"kits", "packs", "vitrine", "orders"} {
		s, op, _, _ := g332Server(t)
		item := createTrade(t, s, "onepiece", g332Box)
		dir := filepath.Join(t.TempDir(), broke+".json")
		if err := os.Mkdir(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		switch broke {
		case "kits":
			s.Kits = kits.NewStore(dir)
		case "packs":
			s.Packs = packs.NewStore(dir)
		case "vitrine":
			s.Vitrine = vitrine.NewStore(dir)
		case "orders":
			s.Checkout.Orders = orders.NewStore(dir, logx.New(io.Discard))
		}
		rec, _ := g332Put(t, s, "onepiece", item.ID, `{"name":"Caixa Renomeada","confirmRename":true}`)
		if rec.Code != http.StatusInternalServerError {
			t.Fatalf("%s quebrado: status = %d: %s", broke, rec.Code, rec.Body)
		}
		if g332Name(t, op, item.ID) != "Caixa Inventada" {
			t.Fatalf("%s quebrado: gravou", broke)
		}
	}
}
