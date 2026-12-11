package api

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"opdeals/internal/game"
	"opdeals/internal/logx"
	"opdeals/internal/orders"
	"opdeals/internal/purchases"
	"opdeals/internal/trades"
)

// orderAwaiting cria um pedido sem estoque com as linhas dadas.
func orderAwaiting(t *testing.T, f *checkoutFixture, lines ...orders.Line) string {
	t.Helper()
	o := f.seed(t, orders.Order{ID: "pedido", Number: 7, Buyer: orders.Buyer{Name: "Ana Exemplo"}, Lines: lines})
	if _, err := f.s.Checkout.Orders.Update(o.ID, func(o *orders.Order) { o.Status = orders.StatusOversold }); err != nil {
		t.Fatal(err)
	}
	return o.ID
}

func listed(t *testing.T, st *trades.Store, lot trades.Trade) trades.Trade {
	t.Helper()
	if _, err := st.SetListings(map[string]trades.Listing{lot.ID: {AskBRL: 20, Listed: true}}); err != nil {
		t.Fatal(err)
	}
	return lot
}

func payOrder(t *testing.T, f *checkoutFixture, id, attempt string) *httptest.ResponseRecorder {
	t.Helper()
	return f.do(t, "PATCH", "/api/orders/"+id, map[string]string{"status": "paid"}, writeHeaders(codeA, attempt))
}

// O estoque de um jogo saiu e o do outro não: a resposta é 409, mas parte gravou.
func TestWriteGuardOrderSoldInPartIsUnknown(t *testing.T) {
	f := guardFixture(t)
	dir := filepath.Join(t.TempDir(), "outro")
	if err := os.Mkdir(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	other := trades.NewStore(filepath.Join(dir, "trades.json"), logx.New(io.Discard))
	f.s.games["pokemon"] = &GameStack{Game: game.Game{ID: "pokemon", Name: "Pokémon"}, Trades: other}
	lot, err := other.Add(trades.Trade{Number: "EX-001", Name: "Outra Carta", Qty: 1, BuyBRL: 5, Status: "holding"})
	if err != nil {
		t.Fatal(err)
	}
	listed(t, other, lot)
	first := listed(t, f.store, holding(t, f))
	id := orderAwaiting(t, f,
		orders.Line{SKU: trades.SKU("onepiece", first), Game: "onepiece", Name: first.Name, Qty: 1, UnitBRL: 20},
		orders.Line{SKU: trades.SKU("pokemon", lot), Game: "pokemon", Name: lot.Name, Qty: 1, UnitBRL: 10})
	if err := os.Chmod(dir, 0o500); err != nil {
		t.Fatal(err)
	}
	defer os.Chmod(dir, 0o755)

	for _, attempt := range []string{"1", "1"} {
		if rec := payOrder(t, f, id, attempt); rec.Code != 409 || !strings.HasPrefix(rec.Body.String(), "baixa falhou") {
			t.Fatalf("tentativa %s = %d %s", attempt, rec.Code, rec.Body)
		}
	}
	if err := os.Chmod(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if rec := payOrder(t, f, id, "2"); messageOf(rec) != writeUnknown {
			t.Fatalf("nova tentativa = %d %s", rec.Code, rec.Body)
		}
		restart(f)
	}
	if left, sold := quantities(t, f); left != 9 || sold != 1 {
		t.Fatalf("sobra %d, vendidas %d", left, sold)
	}
}

func TestWriteGuardOrderThatOpenedPackIsUnknown(t *testing.T) {
	p := packServer(t, 1)
	dir := t.TempDir()
	p.s.WritesPath = filepath.Join(dir, "writes.json")
	p.s.writes = writeGuard{}
	broken := filepath.Join(dir, "purchases.json")
	if err := os.WriteFile(broken, []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	p.s.purchases = purchases.NewStore(broken, nil)
	if _, err := p.store.Update(p.cases.ID, func(t *trades.Trade) { t.PurchaseID = "compra" }); err != nil {
		t.Fatal(err)
	}
	id := orderAwaiting(t, p.checkoutFixture, orders.Line{SKU: linkBoxSKU, Game: "onepiece", Kind: "sealed", Name: "Box OP18", Qty: 2, UnitBRL: 700})
	if rec := payOrder(t, p.checkoutFixture, id, "1"); rec.Code != 409 || !strings.HasPrefix(rec.Body.String(), "abertura de Case OP18 falhou") {
		t.Fatalf("primeira = %d %s", rec.Code, rec.Body)
	}
	if rec := payOrder(t, p.checkoutFixture, id, "2"); messageOf(rec) != writeUnknown {
		t.Fatalf("nova tentativa = %d %s", rec.Code, rec.Body)
	}
	if cases := p.held(t, linkCaseSKU); cases != 1 {
		t.Fatalf("embalagens = %d", cases)
	}
}

func TestWriteGuardOrderRefusedBeforeWritingCanRetry(t *testing.T) {
	f := guardFixture(t)
	id := orderAwaiting(t, f, orders.Line{SKU: "single|onepiece|carta exemplo|ts01-001||", Game: "onepiece", Name: "Carta Exemplo", Qty: 1, UnitBRL: 20})
	if rec := payOrder(t, f, id, "1"); rec.Code != 409 || !strings.HasPrefix(rec.Body.String(), "sem estoque") {
		t.Fatalf("sem estoque = %d %s", rec.Code, rec.Body)
	}
	listed(t, f.store, holding(t, f))
	if rec := payOrder(t, f, id, "2"); rec.Code != 200 {
		t.Fatalf("com estoque = %d %s", rec.Code, rec.Body)
	}
	if left, sold := quantities(t, f); left != 9 || sold != 1 {
		t.Fatalf("sobra %d, vendidas %d", left, sold)
	}
}

// Só o crédito tem guarda próprio: torneio, estorno e X1 repetidos não chegam de novo à Arena.
func TestWriteGuardArenaEventOnce(t *testing.T) {
	f := guardFixture(t)
	arena := &fakeArena{status: http.StatusOK, reply: `{"id":"torneio-1"}`}
	f.s.Arena = arena
	for i, path := range []string{"/events", "/events/e1/end", "/entries/l1/reverse", "/duels/d1/resolve", "/members/m1/approve"} {
		arena.calls = nil
		code := fmt.Sprintf("00000000-0000-4000-8000-%012d", i)
		for _, attempt := range []string{"1", "1", "2"} {
			if rec := f.do(t, "POST", "/api/arena"+path, map[string]string{"name": path}, writeHeaders(code, attempt)); rec.Code != 200 || rec.Body.String() != arena.reply {
				t.Fatalf("%s = %d %s", path, rec.Code, rec.Body)
			}
		}
		if len(arena.calls) != 1 {
			t.Fatalf("%s chegou %d vezes à Arena", path, len(arena.calls))
		}
	}
	arena.calls = nil
	for range 2 {
		f.do(t, "POST", "/api/arena/credit", map[string]string{"userId": "u"}, writeHeaders(codeB, "1"))
	}
	if len(arena.calls) != 2 {
		t.Fatalf("crédito passou pelo guarda do painel: %d", len(arena.calls))
	}
}
