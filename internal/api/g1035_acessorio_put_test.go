package api

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"opdeals/internal/logx"
	"opdeals/internal/orders"
	"opdeals/internal/trades"
)

// G1035: o PUT com kind=accessory leva o item ao estoque dos acessórios na
// hora, grava a data do site e guarda o slug antigo para o 301. Dado inventado.

func putAccessory(t *testing.T, s *Server, gameID, id, body string) *httptest.ResponseRecorder {
	t.Helper()
	return queueCall(t, http.MethodPut, "/api/trades/"+id+"?game="+gameID, id, body, s.handleTradesUpdate)
}

func withOrders(t *testing.T, s *Server) *orders.Store {
	t.Helper()
	s.Checkout.Orders = orders.NewStore(filepath.Join(t.TempDir(), "orders.json"), logx.New(io.Discard))
	return s.Checkout.Orders
}

func addOrder(t *testing.T, st *orders.Store, l orders.Line, mut func(*orders.Order)) {
	t.Helper()
	o, err := st.Create(func(map[string]int, []orders.Order) (orders.Order, error) {
		return orders.Order{Lines: []orders.Line{l}}, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if mut != nil {
		if _, err := st.Update(o.ID, mut); err != nil {
			t.Fatal(err)
		}
	}
}

func TestPutAccessoryMovesTheItemNow(t *testing.T) {
	s, op, acc := twoGameServer(t)
	item := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Deckbox Inventado","qty":4,"buyBRL":20,"shippingBRL":3,"purchaseID":"p1","notes":"x","status":"holding"}`)
	old := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	oldSiteDate(t, op, item.ID, old)

	start := time.Now()
	rec := putAccessory(t, s, "onepiece", item.ID, `{"kind":"accessory"}`)
	end := time.Now()
	if rec.Code != http.StatusOK {
		t.Fatalf("put status = %d: %s", rec.Code, rec.Body.String())
	}
	var out trades.Trade
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	if _, ok := ledgerTrades(t, op)[item.ID]; ok {
		t.Fatal("o item ficou no estoque do jogo")
	}
	got, ok := ledgerTrades(t, acc)[item.ID]
	if !ok {
		t.Fatal("o item não chegou aos acessórios")
	}
	if got.Kind != trades.KindAccessory || got.Slug != item.Slug || !got.CreatedAt.Equal(item.CreatedAt) ||
		got.Qty != 4 || got.BuyBRL != 20 || got.ShippingBRL != 3 || got.PurchaseID != "p1" || got.Notes != "x" || got.Status != "holding" {
		t.Fatalf("o item mudou além do tipo: %+v", got)
	}
	if got.SiteChangedAt.Before(start) || got.SiteChangedAt.After(end) {
		t.Fatalf("siteChangedAt = %v, queria entre %v e %v", got.SiteChangedAt, start, end)
	}
	if want := []string{trades.Slug("onepiece", item)}; !slices.Equal(got.FormerSlugs, want) {
		t.Fatalf("formerSlugs = %v, queria %v", got.FormerSlugs, want)
	}
	if out.ID != got.ID || !out.SiteChangedAt.Equal(got.SiteChangedAt) || !slices.Equal(out.FormerSlugs, got.FormerSlugs) {
		t.Fatalf("resposta %+v, arquivo %+v", out, got)
	}
}

// Item que já era acessório mas ficou no jogo (antes do G1035): uma edição que
// não muda nada do site também leva o item e grava a data, porque a URL muda.
func TestPutMovesALeftoverAccessoryAndStampsTheDate(t *testing.T) {
	s, op, acc := twoGameServer(t)
	left := trades.Trade{ID: "sobra1", Kind: trades.KindAccessory, Name: "Playmat Inventado", Slug: "playmat-inventado", Qty: 1, BuyBRL: 30, Status: "holding",
		SiteChangedAt: time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC)}
	if err := op.Append([]trades.Trade{left}); err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	if rec := putAccessory(t, s, "onepiece", left.ID, `{"notes":"so a nota"}`); rec.Code != http.StatusOK {
		t.Fatalf("put status = %d: %s", rec.Code, rec.Body.String())
	}
	got, ok := ledgerTrades(t, acc)[left.ID]
	if !ok {
		t.Fatal("a sobra não foi para os acessórios")
	}
	if _, still := ledgerTrades(t, op)[left.ID]; still {
		t.Fatal("a sobra ficou no jogo")
	}
	if got.SiteChangedAt.Before(start) {
		t.Fatalf("siteChangedAt = %v, queria a hora da troca", got.SiteChangedAt)
	}
	if !slices.Equal(got.FormerSlugs, []string{"onepiece-playmat-inventado"}) {
		t.Fatalf("formerSlugs = %v", got.FormerSlugs)
	}
}

// O 301: a vitrine publica o slug novo e o antigo no mesmo item, e o SKU já é o
// dos acessórios. O redirecionamento em si é do site (storefront/).
func TestStorefrontPublishesTheFormerSlug(t *testing.T) {
	s, op, acc := twoGameServer(t)
	item := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Sleeve Inventado","qty":2,"buyBRL":10,"status":"holding"}`)
	other := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Caixa Inventada","qty":1,"buyBRL":50,"status":"holding"}`)
	op.SetListings(map[string]trades.Listing{item.ID: {AskBRL: 39.9, Listed: true}, other.ID: {AskBRL: 99, Listed: true}})
	oldSlug := trades.Slug("onepiece", item)

	if rec := putAccessory(t, s, "onepiece", item.ID, `{"kind":"accessory"}`); rec.Code != http.StatusOK {
		t.Fatalf("put status = %d: %s", rec.Code, rec.Body.String())
	}
	// Uma edição depois, já nos acessórios, guarda o slug antigo, e o corpo não
	// escreve o campo.
	if rec := putAccessory(t, s, "onepiece", item.ID, `{"notes":"depois","formerSlugs":["inventado"]}`); rec.Code != http.StatusOK {
		t.Fatalf("segundo put status = %d: %s", rec.Code, rec.Body.String())
	}
	moved := ledgerTrades(t, acc)[item.ID]

	rec := httptest.NewRecorder()
	s.handleStorefront(rec, httptest.NewRequest(http.MethodGet, "/api/storefront", nil))
	var resp storefrontResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	var seen bool
	for _, it := range resp.Items {
		switch it.Name {
		case "Sleeve Inventado":
			seen = true
			if it.Game != accessoryGameID || it.SKU != trades.SKU(accessoryGameID, moved) || it.Slug != trades.Slug(accessoryGameID, moved) {
				t.Fatalf("item publicado fora dos acessórios: %+v", it)
			}
			if it.Slug == oldSlug || !slices.Equal(it.FormerSlugs, []string{oldSlug}) {
				t.Fatalf("slug %q, formerSlugs %v, queria o antigo %q", it.Slug, it.FormerSlugs, oldSlug)
			}
		case "Caixa Inventada":
			if it.FormerSlugs != nil {
				t.Fatalf("item que não mudou com formerSlugs %v", it.FormerSlugs)
			}
		}
	}
	if !seen {
		t.Fatal("o acessório sumiu da vitrine")
	}
	if strings.Contains(rec.Body.String(), `"inventado"`) {
		t.Fatal("o corpo do PUT escreveu formerSlugs")
	}
}

// 409: pedido do site em aberto (pago, ainda não enviado) com o SKU do item.
func TestPutAccessoryRefusesAnOpenSiteOrder(t *testing.T) {
	s, op, acc := twoGameServer(t)
	st := withOrders(t, s)
	item := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Deckbox Inventado","qty":3,"buyBRL":20,"status":"holding"}`)
	addOrder(t, st, orders.Line{SKU: trades.SKU("onepiece", item), Game: "onepiece", Name: item.Name, Qty: 1, TradeIDs: []string{"outro"}},
		func(o *orders.Order) { o.Status = orders.StatusPaid })

	rec := putAccessory(t, s, "onepiece", item.ID, `{"kind":"accessory"}`)
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "pedido do site em aberto") {
		t.Fatalf("status = %d: %s, queria 409 com o motivo", rec.Code, rec.Body.String())
	}
	assertStayed(t, op, acc, item)
}

// 409: carrinho reservado (pedido pendente, dentro do prazo) com o SKU do item.
func TestPutAccessoryRefusesAReservedCart(t *testing.T) {
	s, op, acc := twoGameServer(t)
	st := withOrders(t, s)
	item := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Deckbox Inventado","qty":3,"buyBRL":20,"status":"holding"}`)
	addOrder(t, st, orders.Line{SKU: trades.SKU("onepiece", item), Game: "onepiece", Name: item.Name, Qty: 1},
		func(o *orders.Order) { o.ExpiresAt = time.Now().Add(time.Hour) })

	rec := putAccessory(t, s, "onepiece", item.ID, `{"kind":"accessory"}`)
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "carrinho reservado") {
		t.Fatalf("status = %d: %s, queria 409 com o motivo", rec.Code, rec.Body.String())
	}
	assertStayed(t, op, acc, item)
}

// 409: o pedido guarda o id do item com o jogo, mesmo entregue. A devolução
// procura o item pelo jogo da linha (ledgerForGame).
func TestPutAccessoryRefusesAnItemASiteOrderNames(t *testing.T) {
	for _, returned := range []bool{false, true} {
		s, op, acc := twoGameServer(t)
		st := withOrders(t, s)
		item := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Deckbox Inventado","qty":3,"buyBRL":20,"status":"holding"}`)
		line := orders.Line{SKU: "outro-sku", Game: "onepiece", Name: item.Name, Qty: 1, TradeIDs: []string{item.ID}}
		if returned {
			line.TradeIDs, line.ReturnedTradeIDs = nil, []string{item.ID}
		}
		addOrder(t, st, line, func(o *orders.Order) { o.Status = orders.StatusDelivered })

		rec := putAccessory(t, s, "onepiece", item.ID, `{"kind":"accessory"}`)
		if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "saiu num pedido do site") {
			t.Fatalf("devolvido=%v: status = %d: %s, queria 409 com o motivo", returned, rec.Code, rec.Body.String())
		}
		assertStayed(t, op, acc, item)
	}
}

// Carrinho vencido, pedido concluído ou de outro SKU não seguram a troca.
func TestPutAccessoryIgnoresOrdersThatHoldNothing(t *testing.T) {
	s, _, acc := twoGameServer(t)
	st := withOrders(t, s)
	item := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Deckbox Inventado","qty":3,"buyBRL":20,"status":"holding"}`)
	sku := trades.SKU("onepiece", item)
	addOrder(t, st, orders.Line{SKU: sku, Game: "onepiece", Qty: 1},
		func(o *orders.Order) { o.ExpiresAt = time.Now().Add(-time.Minute) })
	addOrder(t, st, orders.Line{SKU: sku, Game: "onepiece", Qty: 1, TradeIDs: []string{"outro"}},
		func(o *orders.Order) { o.Status = orders.StatusDelivered })
	addOrder(t, st, orders.Line{SKU: "onepiece|outro", Game: "onepiece", Qty: 1}, nil)
	addOrder(t, st, orders.Line{SKU: sku, Game: "pokemon", Qty: 1, TradeIDs: []string{"outro"}},
		func(o *orders.Order) { o.Status = orders.StatusPaid })

	if rec := putAccessory(t, s, "onepiece", item.ID, `{"kind":"accessory"}`); rec.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", rec.Code, rec.Body.String())
	}
	if _, ok := ledgerTrades(t, acc)[item.ID]; !ok {
		t.Fatal("o item não foi para os acessórios")
	}
}

// Se os acessórios não gravam, o item volta ao jogo e o PUT responde 500.
func TestPutAccessoryRollsBackWhenTheSharedLedgerFails(t *testing.T) {
	s, op, _ := twoGameServer(t)
	item := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Deckbox Inventado","qty":3,"buyBRL":20,"status":"holding"}`)
	broken := filepath.Join(t.TempDir(), "pasta.json")
	if err := os.Mkdir(broken, 0o755); err != nil {
		t.Fatal(err)
	}
	s.accessories = trades.NewStore(broken, logx.New(io.Discard))

	if rec := putAccessory(t, s, "onepiece", item.ID, `{"kind":"accessory"}`); rec.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, queria 500", rec.Code)
	}
	back, ok := ledgerTrades(t, op)[item.ID]
	if !ok {
		t.Fatal("o item não voltou ao jogo")
	}
	if back.Qty != 3 || back.Slug != item.Slug || back.FormerSlugs != nil {
		t.Fatalf("voltou diferente: %+v", back)
	}
}

// O resto segue igual: editar sem virar acessório não move, sem estoque de
// acessórios o PUT não move, e o create continua escolhendo pelo tipo.
func TestPutWithoutAccessoryKeepsTheGameLedger(t *testing.T) {
	s, op, acc := twoGameServer(t)
	item := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Caixa Inventada","qty":1,"buyBRL":50,"status":"holding"}`)
	if rec := putAccessory(t, s, "onepiece", item.ID, `{"notes":"nota","kind":"sealed"}`); rec.Code != http.StatusOK {
		t.Fatalf("put status = %d: %s", rec.Code, rec.Body.String())
	}
	if got, ok := ledgerTrades(t, op)[item.ID]; !ok || got.FormerSlugs != nil || got.Notes != "nota" {
		t.Fatalf("o item saiu do jogo ou ganhou formerSlugs: %+v %v", got, ok)
	}
	if len(ledgerTrades(t, acc)) != 0 {
		t.Fatal("os acessórios ganharam item")
	}

	s.accessories = nil
	if rec := putAccessory(t, s, "onepiece", item.ID, `{"kind":"accessory"}`); rec.Code != http.StatusOK {
		t.Fatalf("put sem acessórios status = %d: %s", rec.Code, rec.Body.String())
	}
	if got := ledgerTrades(t, op)[item.ID]; got.Kind != trades.KindAccessory || got.FormerSlugs != nil {
		t.Fatalf("sem estoque de acessórios: %+v", got)
	}
}

func TestCreateStillFilesByKind(t *testing.T) {
	s, op, acc := twoGameServer(t)
	sealed := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Caixa Inventada","qty":1,"buyBRL":50,"status":"holding","formerSlugs":["x"]}`)
	sleeve := createTrade(t, s, "onepiece", `{"kind":"accessory","name":"Sleeve Inventado","qty":1,"buyBRL":10,"status":"holding","formerSlugs":["x"]}`)
	if got, ok := ledgerTrades(t, op)[sealed.ID]; !ok || got.FormerSlugs != nil {
		t.Fatalf("selado: %+v %v", got, ok)
	}
	if got, ok := ledgerTrades(t, acc)[sleeve.ID]; !ok || got.FormerSlugs != nil || !got.SiteChangedAt.IsZero() {
		t.Fatalf("acessório: %+v %v", got, ok)
	}
}

func assertStayed(t *testing.T, op, acc *trades.Store, item trades.Trade) {
	t.Helper()
	got, ok := ledgerTrades(t, op)[item.ID]
	if !ok || got.Kind != item.Kind || got.FormerSlugs != nil {
		t.Fatalf("o item recusado mudou: %+v %v", got, ok)
	}
	if _, moved := ledgerTrades(t, acc)[item.ID]; moved {
		t.Fatal("o item recusado foi para os acessórios")
	}
}
