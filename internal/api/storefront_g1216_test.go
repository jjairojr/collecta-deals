package api

import (
	"bytes"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"opdeals/internal/game"
	"opdeals/internal/logx"
	"opdeals/internal/trades"
)

// G1216: when one game's stock file cannot be read, /api/storefront logs it and
// answers 503 instead of 200 without the game (which took it off the feed, the
// sitemap and the lists, and made the cart read its items as sold out).

func twoGameStorefront(t *testing.T) (*Server, string) {
	t.Helper()
	lg := logx.New(io.Discard)
	dir := t.TempDir()
	op := trades.NewStore(filepath.Join(dir, "op.json"), lg)
	pk := trades.NewStore(filepath.Join(dir, "pk.json"), lg)
	for _, st := range []*trades.Store{op, pk} {
		tr, err := st.Add(trades.Trade{Number: "X-001", Name: "Carta", Set: "S1", Qty: 1, Status: "holding"})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := st.SetListings(map[string]trades.Listing{tr.ID: {AskBRL: 100, Listed: true}}); err != nil {
			t.Fatal(err)
		}
	}
	return &Server{defaultGame: "onepiece", games: map[string]*GameStack{
		"onepiece": {Game: game.Game{ID: "onepiece", Name: "One Piece"}, Trades: op},
		"pokemon":  {Game: game.Game{ID: "pokemon", Name: "Pokémon"}, Trades: pk},
	}}, dir
}

func getStorefront(s *Server) (*httptest.ResponseRecorder, storefrontResponse) {
	rec := httptest.NewRecorder()
	s.handleStorefront(rec, httptest.NewRequest(http.MethodGet, "/api/storefront", nil))
	var resp storefrontResponse
	json.Unmarshal(rec.Body.Bytes(), &resp)
	return rec, resp
}

func TestStorefrontUnreadableGameIs503(t *testing.T) {
	s, dir := twoGameStorefront(t)
	if rec, resp := getStorefront(s); rec.Code != http.StatusOK || resp.Count != 2 {
		t.Fatalf("healthy: status %d, %d items, want 200 with 2", rec.Code, resp.Count)
	}

	var logged bytes.Buffer
	log.SetOutput(&logged)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	// Pokémon file cut in the middle of a write.
	if err := os.WriteFile(filepath.Join(dir, "pk.json"), []byte(`[{"id":"abc","name":"Car`), 0o644); err != nil {
		t.Fatal(err)
	}
	rec, resp := getStorefront(s)
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("status = %d with %d items, want 503: a 200 without Pokémon drops the game from the feed and the site", rec.Code, resp.Count)
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-store" {
		t.Errorf("Cache-Control = %q, want no-store", got)
	}
	if !strings.Contains(logged.String(), "pokemon") {
		t.Errorf("log = %q, want a line naming the game", logged.String())
	}
	if strings.Contains(rec.Body.String(), dir) {
		t.Errorf("body leaks the file path: %q", rec.Body.String())
	}
}

func TestStorefrontGameWithoutFileYetStays200(t *testing.T) {
	s, dir := twoGameStorefront(t)
	if err := os.Remove(filepath.Join(dir, "pk.json")); err != nil {
		t.Fatal(err)
	}
	rec, resp := getStorefront(s)
	if rec.Code != http.StatusOK || resp.Count != 1 {
		t.Fatalf("status %d, %d items, want 200 with the One Piece item", rec.Code, resp.Count)
	}
}
