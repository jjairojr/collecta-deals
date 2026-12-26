package api

import (
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"testing"
	"time"

	"opdeals/internal/compare"
	"opdeals/internal/game"
	"opdeals/internal/logx"
	"opdeals/internal/model"
	"opdeals/internal/pipeline"
	"opdeals/internal/store"
	"opdeals/internal/trades"
)

func dealsWith(t *testing.T, path string, at time.Time, usd float64) *store.Store {
	t.Helper()
	snap := model.Snapshot{
		Prices:    []model.USPrice{{Number: "OP16-080", Name: "Teach", SetCode: "OP16", MarketUSD: usd, LowUSD: usd}},
		FXRate:    5.5,
		UpdatedAt: at,
	}
	body, _ := json.Marshal(snap)
	if err := os.WriteFile(path, body, 0o644); err != nil {
		t.Fatal(err)
	}
	st := store.New(path, logx.New(io.Discard), pipeline.Options{Game: game.OnePiece()})
	if err := st.Load(); err != nil {
		t.Fatal(err)
	}
	return st
}

// G1234: o índice de preços é montado uma vez por snapshot e refeito quando o
// snapshot muda.
func TestPriceIndexPerSnapshotG1234(t *testing.T) {
	path := filepath.Join(t.TempDir(), "snapshot.json")
	at := time.Date(2026, 12, 26, 10, 0, 0, 0, time.UTC)
	deals := dealsWith(t, path, at, 10)
	gs := &GameStack{Game: game.OnePiece(), Deals: deals}
	s := &Server{games: map[string]*GameStack{"onepiece": gs}, defaultGame: "onepiece"}

	m := func() map[string]model.USPrice {
		snap := deals.Snapshot()
		return s.usdIndex(deals, snap, compare.MatcherFor(gs.Game))
	}
	a, b := m(), m()
	if reflect.ValueOf(a).Pointer() != reflect.ValueOf(b).Pointer() {
		t.Fatal("o mesmo snapshot montou o índice duas vezes")
	}
	lookup, fx := s.priceLookup(gs)
	if usd, _, ok := lookup("OP16-080", "Teach", "OP16"); !ok || usd != 10 || fx != 5.5 {
		t.Fatalf("preço = %v %v, câmbio %v; queria 10 e 5,5", usd, ok, fx)
	}

	// Nova varredura: outro snapshot, outro preço.
	body, _ := json.Marshal(model.Snapshot{
		Prices:    []model.USPrice{{Number: "OP16-080", Name: "Teach", SetCode: "OP16", MarketUSD: 12, LowUSD: 12}},
		FXRate:    5.5,
		UpdatedAt: at.Add(time.Hour),
	})
	if err := os.WriteFile(path, body, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := deals.Load(); err != nil {
		t.Fatal(err)
	}
	if c := m(); reflect.ValueOf(c).Pointer() == reflect.ValueOf(a).Pointer() {
		t.Fatal("snapshot novo usou o índice velho")
	}
	lookup, _ = s.priceLookup(gs)
	if usd, _, _ := lookup("OP16-080", "Teach", "OP16"); usd != 12 {
		t.Fatalf("depois da varredura o preço é %v, queria 12", usd)
	}
}

// G1234: jogo sem item pula o índice e o resumo sai igual ao de antes.
func TestEmptyGameSkipsIndexG1234(t *testing.T) {
	path := filepath.Join(t.TempDir(), "snapshot.json")
	deals := dealsWith(t, path, time.Now(), 10)
	gs := &GameStack{Game: game.OnePiece(), Deals: deals}
	s := &Server{games: map[string]*GameStack{"onepiece": gs}, defaultGame: "onepiece"}

	got := s.portfolioOf(gs, []trades.Trade{}, 90)
	if _, ok := s.usdIndexes.Load(deals); ok {
		t.Fatal("jogo sem item montou o índice")
	}
	lookup, fx := s.priceLookup(gs)
	want := trades.BuildPortfolio([]trades.Trade{}, 90, fx, lookup)
	gb, _ := json.Marshal(got)
	wb, _ := json.Marshal(want)
	if string(gb) != string(wb) {
		t.Fatalf("resumo mudou:\n got %s\nwant %s", gb, wb)
	}
}
