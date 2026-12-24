package api

import (
	"encoding/json"
	"io"
	"math"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"opdeals/internal/game"
	"opdeals/internal/logx"
	"opdeals/internal/trades"
)

func listResponseOf(t *testing.T, s *Server, gameID string) tradesListResponse {
	t.Helper()
	rec := httptest.NewRecorder()
	s.handleTradesList(rec, httptest.NewRequest(http.MethodGet, "/api/trades?game="+gameID, nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("list %s status = %d", gameID, rec.Code)
	}
	var resp tradesListResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	return resp
}

func near(a, b float64) bool { return math.Abs(a-b) < 0.005 }

// G593: each game's summary counts only its own items, the accessories are
// summarized once apart, and games + accessories add up to the overall total.
func TestTradesSummaryLeavesAccessoriesOutG593(t *testing.T) {
	s, _, _ := twoGameServer(t)
	lor := trades.NewStore(filepath.Join(t.TempDir(), "trades-lor.json"), logx.New(io.Discard))
	s.games["lorcana"] = &GameStack{Game: game.Game{ID: "lorcana", Name: "Lorcana"}, Trades: lor}

	createTrade(t, s, "onepiece", `{"number":"OP16-080","name":"Teach","set":"OP16","qty":2,"buyBRL":100,"refUSD":40,"status":"holding"}`)
	createTrade(t, s, "pokemon", `{"kind":"sealed","name":"Booster","qty":3,"buyBRL":30,"manualBRL":55.9,"status":"holding"}`)
	createTrade(t, s, "onepiece", `{"kind":"accessory","name":"Sleeves","qty":5,"buyBRL":20,"manualBRL":35,"status":"holding"}`)
	createTrade(t, s, "pokemon", `{"kind":"accessory","name":"Deckbox","qty":1,"buyBRL":30,"manualBRL":50,"status":"holding"}`)

	op := listResponseOf(t, s, "onepiece")
	pkm := listResponseOf(t, s, "pokemon")
	lorResp := listResponseOf(t, s, "lorcana")

	// Own items only.
	if op.Summary.Holdings != 1 || !near(op.Summary.InvestedBRL, 200) {
		t.Errorf("onepiece summary = %+v, want 1 holding, R$ 200 invested", op.Summary)
	}
	if pkm.Summary.Holdings != 1 || !near(pkm.Summary.InvestedBRL, 90) || !near(pkm.Summary.MarketBRL, 167.7) {
		t.Errorf("pokemon summary = %+v, want 1 holding, R$ 90 invested, R$ 167,70 market", pkm.Summary)
	}
	if lorResp.Summary.Holdings != 0 || lorResp.Summary.InvestedBRL != 0 || lorResp.Summary.MarketBRL != 0 {
		t.Errorf("lorcana summary = %+v, want zero (no own items)", lorResp.Summary)
	}

	// Accessories once, the same in every game and in /api/portfolio/all.
	rec := httptest.NewRecorder()
	s.handlePortfolioAll(rec, httptest.NewRequest(http.MethodGet, "/api/portfolio/all", nil))
	var all portfolioAllResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &all); err != nil {
		t.Fatal(err)
	}
	if all.Accessories == nil {
		t.Fatal("portfolio/all has no accessories row")
	}
	for id, r := range map[string]tradesListResponse{"onepiece": op, "pokemon": pkm, "lorcana": lorResp} {
		if r.AccessoriesSummary == nil || *r.AccessoriesSummary != *all.Accessories {
			t.Errorf("%s accessoriesSummary = %+v, want %+v", id, r.AccessoriesSummary, all.Accessories)
		}
	}
	acc := all.Accessories
	if acc.Holdings != 2 || !near(acc.InvestedBRL, 130) || !near(acc.MarketBRL, 225) {
		t.Errorf("accessories = %+v, want 2 holdings, R$ 130 invested, R$ 225 market", acc)
	}

	// Games + accessories = total.
	h := op.Summary.Holdings + pkm.Summary.Holdings + lorResp.Summary.Holdings + acc.Holdings
	inv := op.Summary.InvestedBRL + pkm.Summary.InvestedBRL + lorResp.Summary.InvestedBRL + acc.InvestedBRL
	mkt := op.Summary.MarketBRL + pkm.Summary.MarketBRL + lorResp.Summary.MarketBRL + acc.MarketBRL
	if h != all.Total.Holdings || !near(inv, all.Total.InvestedBRL) || !near(mkt, all.Total.MarketBRL) {
		t.Errorf("games + accessories = %d / %.2f / %.2f, total = %d / %.2f / %.2f",
			h, inv, mkt, all.Total.Holdings, all.Total.InvestedBRL, all.Total.MarketBRL)
	}

	// The old call still answers the same list: accessories stay in every game's
	// trades, and the response still decodes as the old shape.
	for _, id := range []string{"onepiece", "pokemon", "lorcana"} {
		old := portfolioOf(t, s, id)
		n := 0
		for _, tv := range old.Trades {
			if tv.Kind == trades.KindAccessory {
				n++
			}
		}
		if n != 2 {
			t.Errorf("%s list has %d accessories, want 2", id, n)
		}
	}
	if got := len(op.Trades); got != 3 {
		t.Errorf("onepiece list = %d trades, want 3 (own card + 2 accessories)", got)
	}
}

// Without an accessories ledger the new field is absent and the summary is the
// game's own, as before.
func TestTradesSummaryWithoutAccessoriesLedgerG593(t *testing.T) {
	s, _, _ := twoGameServer(t)
	s.accessories = nil
	createTrade(t, s, "onepiece", `{"number":"OP16-080","name":"Teach","set":"OP16","qty":1,"buyBRL":100,"status":"holding"}`)
	rec := httptest.NewRecorder()
	s.handleTradesList(rec, httptest.NewRequest(http.MethodGet, "/api/trades?game=onepiece", nil))
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(rec.Body.Bytes(), &raw); err != nil {
		t.Fatal(err)
	}
	if _, ok := raw["accessoriesSummary"]; ok {
		t.Error("accessoriesSummary present without an accessories ledger")
	}
	for _, k := range []string{"targetPct", "fxRate", "summary", "trades"} {
		if _, ok := raw[k]; !ok {
			t.Errorf("field %q missing from the old shape", k)
		}
	}
}
