package api

import (
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"testing"
	"time"

	"opdeals/internal/logx"
	"opdeals/internal/trades"
)

func writeLedger(t *testing.T, path string, ts []trades.Trade) *trades.Store {
	t.Helper()
	body, err := json.Marshal(ts)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, body, 0o644); err != nil {
		t.Fatal(err)
	}
	return trades.NewStore(path, logx.New(io.Discard))
}

// G593, lab 3edf7f45: the real ledger comes back from List with spare capacity
// (cap > len). Appending the accessories then wrote into the same memory as the
// game's own list, and the sort moved them into it: the summary gained the
// accessories and lost the game's oldest items (One Piece showed 184 items and
// 29 sold instead of 182 and 31). The own summary must stay the game's own.
func TestTradesSummaryOwnLedgerWithSpareCapacityG593(t *testing.T) {
	s, _, _ := twoGameServer(t)
	dir := t.TempDir()
	base := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	at := func(h int) time.Time { return base.Add(time.Duration(h) * time.Hour) }

	// Five own items, the two oldest sold; all older than the accessories.
	own := []trades.Trade{
		{ID: "o1", Kind: "sealed", Name: "Booster A", Qty: 1, BuyBRL: 10, Status: "sold", SellPrice: 30, SellCurrency: "BRL", CreatedAt: at(0)},
		{ID: "o2", Kind: "sealed", Name: "Booster B", Qty: 1, BuyBRL: 20, Status: "sold", SellPrice: 40, SellCurrency: "BRL", CreatedAt: at(1)},
		{ID: "o3", Kind: "sealed", Name: "Booster C", Qty: 1, BuyBRL: 30, ManualBRL: 50, Status: "holding", CreatedAt: at(2)},
		{ID: "o4", Kind: "sealed", Name: "Booster D", Qty: 1, BuyBRL: 40, ManualBRL: 60, Status: "holding", CreatedAt: at(3)},
		{ID: "o5", Kind: "sealed", Name: "Booster E", Qty: 1, BuyBRL: 50, ManualBRL: 70, Status: "holding", CreatedAt: at(4)},
	}
	acc := []trades.Trade{
		{ID: "a1", Kind: trades.KindAccessory, Name: "Sleeves", Qty: 1, BuyBRL: 200, ManualBRL: 300, Status: "holding", CreatedAt: at(10)},
		{ID: "a2", Kind: trades.KindAccessory, Name: "Deckbox", Qty: 1, BuyBRL: 250, ManualBRL: 350, Status: "holding", CreatedAt: at(11)},
	}
	s.games["onepiece"].Trades = writeLedger(t, filepath.Join(dir, "trades.json"), own)
	s.accessories = writeLedger(t, filepath.Join(dir, "accessories.json"), acc)

	// The fixture only proves the bug when the list has room for the accessories,
	// as the real ledger does.
	list, err := s.games["onepiece"].Trades.List()
	if err != nil {
		t.Fatal(err)
	}
	if cap(list)-len(list) < len(acc) {
		t.Fatalf("ledger cap %d, len %d: no spare room for %d accessories, the test would not reproduce the lab", cap(list), len(list), len(acc))
	}

	got := listResponseOf(t, s, "onepiece")
	sum := got.Summary
	if sum.Holdings != 3 || sum.Sold != 2 {
		t.Errorf("onepiece summary = %d holdings, %d sold; want 3 and 2 (own items only)", sum.Holdings, sum.Sold)
	}
	if !near(sum.InvestedBRL, 120) || !near(sum.CostOfSoldBRL, 30) || !near(sum.ProceedsBRL, 70) {
		t.Errorf("onepiece summary = invested %.2f, cost of sold %.2f, proceeds %.2f; want 120, 30, 70",
			sum.InvestedBRL, sum.CostOfSoldBRL, sum.ProceedsBRL)
	}
	if got.AccessoriesSummary == nil || got.AccessoriesSummary.Holdings != 2 || !near(got.AccessoriesSummary.InvestedBRL, 450) {
		t.Errorf("accessoriesSummary = %+v, want 2 holdings, R$ 450 invested", got.AccessoriesSummary)
	}
	// The list itself still carries everything, newest first.
	if len(got.Trades) != 7 || got.Trades[0].ID != "a2" || got.Trades[6].ID != "o1" {
		ids := make([]string, len(got.Trades))
		for i, tv := range got.Trades {
			ids[i] = tv.ID
		}
		t.Errorf("list = %v, want 7 trades from a2 down to o1", ids)
	}
}
