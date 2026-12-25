package api

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"opdeals/internal/game"
	"opdeals/internal/tracking"
)

// G1164: "vendas por captura" with every set. The answer must not change, the
// work must stop when the client gives up, and a client that gives up must not
// leave "superfluous response.WriteHeader" in the log.

func g1164Stack(t *testing.T, sets, slots, cards int) *GameStack {
	t.Helper()
	st := tracking.NewStore(t.TempDir(), nil)
	start := time.Date(2026, 7, 1, 0, 0, 0, 0, time.UTC)
	for s := 0; s < sets; s++ {
		set := fmt.Sprintf("OP-%02d", 10+s)
		for i := 0; i < slots; i++ {
			at := start.Add(time.Duration(i) * 6 * time.Hour)
			d := tracking.DaySnapshot{Set: set, Date: at.Format("2006-01-02T15"), CapturedAt: at}
			for c := 0; c < cards; c++ {
				num := fmt.Sprintf("OP%02d-%03d", 10+s, c)
				q := 5000 - i*((c%3)+1)
				d.Cards = append(d.Cards, tracking.CardDay{
					Number: num, Name: "Carta " + num, LowBRL: float64(10 + c),
					URL: "https://www.example.com/?view=cards/card&card=" + num,
					Stores: []tracking.StoreQty{
						{StoreID: 1, StoreName: "Loja A", Condition: "2", Language: "2", Quantity: q, Known: true, PriceBRL: float64(10 + c), PriceKnown: true},
						{StoreID: 2, StoreName: "Loja B", Condition: "2", Language: "8", Quantity: q / 2, Known: true, PriceBRL: float64(12 + c), PriceKnown: true},
					},
				})
			}
			if err := st.SaveDay(d); err != nil {
				t.Fatal(err)
			}
		}
	}
	return &GameStack{Game: game.OnePiece(), Track: st}
}

func g1164Server(gs *GameStack) *Server {
	return &Server{games: map[string]*GameStack{"op": gs}, defaultGame: "op"}
}

// oldSoldBySnapshot is the answer as main computed it, from the files.
func oldSoldBySnapshot(t *testing.T, s *Server, gs *GameStack, set string) []byte {
	t.Helper()
	resp := snapshotSalesResponse{Set: set, Snapshots: []tracking.SnapshotSales{}}
	if set == "ALL" {
		var perSet [][]tracking.SnapshotSales
		for _, sc := range s.trackSets(gs) {
			days, err := gs.Track.LoadRange(sc, "", "")
			if err != nil || len(days) < 2 {
				continue
			}
			snaps := tracking.SalesBySnapshot(days)
			for i := range snaps {
				for j := range snaps[i].Cards {
					snaps[i].Cards[j].Set = sc
				}
			}
			perSet = append(perSet, snaps)
		}
		resp.Snapshots = tracking.PoolSnapshotSales(perSet)
	} else {
		days, err := gs.Track.LoadRange(set, "", "")
		if err != nil {
			t.Fatal(err)
		}
		resp.Snapshots = tracking.SalesBySnapshot(days)
	}
	body, err := json.Marshal(resp)
	if err != nil {
		t.Fatal(err)
	}
	return append(body, '\n')
}

func getSold(t *testing.T, s *Server, query string) []byte {
	t.Helper()
	rec := httptest.NewRecorder()
	s.handleSalesBySnapshot(rec, httptest.NewRequest("GET", "/api/tracking/sold-by-snapshot?"+query, nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("%s: status %d %s", query, rec.Code, rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); ct != "application/json" {
		t.Fatalf("%s: content type %q", query, ct)
	}
	return rec.Body.Bytes()
}

func TestSoldBySnapshotSameAnswerWithCache(t *testing.T) {
	gs := g1164Stack(t, 3, 9, 8)
	s := g1164Server(gs)
	wantAll := oldSoldBySnapshot(t, s, gs, "ALL")
	wantOne := oldSoldBySnapshot(t, s, gs, "OP-11")
	for round := 0; round < 3; round++ {
		if got := getSold(t, s, "set=ALL"); !bytes.Equal(got, wantAll) {
			t.Fatalf("round %d: ALL answer changed", round)
		}
		// After ALL tagged the cards with their set, the single set answer
		// still has no set on the cards: the cache was not changed in place.
		if got := getSold(t, s, "set=OP-11"); !bytes.Equal(got, wantOne) {
			t.Fatalf("round %d: single set answer changed", round)
		}
	}
	if got := getSold(t, s, "set=NOPE"); !bytes.Equal(got, oldSoldBySnapshot(t, s, gs, "NOPE")) {
		t.Fatalf("unknown set answer changed: %s", got)
	}
}

func TestSoldBySnapshotClientAlreadyGone(t *testing.T) {
	s := g1164Server(g1164Stack(t, 2, 6, 4))
	for _, set := range []string{"ALL", "OP-10"} {
		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		rec := httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/api/tracking/sold-by-snapshot?set="+set, nil).WithContext(ctx)
		s.handleSalesBySnapshot(rec, req)
		if rec.Body.Len() != 0 || rec.Header().Get("Content-Type") != "" {
			t.Errorf("%s: wrote %d bytes (%q) for a client that is gone", set, rec.Body.Len(), rec.Header().Get("Content-Type"))
		}
	}
}

func TestSoldBySnapshotClientGivesUpMidway(t *testing.T) {
	s := g1164Server(g1164Stack(t, 3, 24, 150))
	logged := giveUpMidway(t, s.handleSalesBySnapshot)
	if strings.Contains(logged, "superfluous") {
		t.Fatalf("server log: %s", logged)
	}
}
