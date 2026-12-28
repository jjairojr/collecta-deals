package api

import (
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// G1216 (REACEITE-663): the 503 must hold on every call while the game's file is bad, not
// only the first one. If a failed read were kept as an empty list (a stock cache, for
// example), the 2nd call would answer 200 without the game, the exact problem G1216 fixes.
// Once the file is good again, the next call is 200 with the game.

func wantStorefront(t *testing.T, s *Server, step string, calls, code int) {
	t.Helper()
	for i := 1; i <= calls; i++ {
		rec, resp := getStorefront(s)
		if rec.Code != code {
			t.Fatalf("%s, call %d: status %d with %d items, want %d", step, i, rec.Code, resp.Count, code)
		}
		if code == http.StatusServiceUnavailable {
			if cc := rec.Header().Get("Cache-Control"); cc != "no-store" {
				t.Fatalf("%s, call %d: Cache-Control %q, want no-store", step, i, cc)
			}
			continue
		}
		if resp.Count != 2 {
			t.Fatalf("%s, call %d: %d items, want 2 (One Piece and Pokémon)", step, i, resp.Count)
		}
	}
}

func TestStorefrontBadGameFileIs503UntilFixed(t *testing.T) {
	log.SetOutput(io.Discard)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })

	t.Run("file cut in the middle of a write", func(t *testing.T) {
		s, dir := twoGameStorefront(t)
		pk := filepath.Join(dir, "pk.json")
		good, err := os.ReadFile(pk)
		if err != nil {
			t.Fatal(err)
		}
		wantStorefront(t, s, "healthy", 2, http.StatusOK)
		if err := os.WriteFile(pk, []byte(`[{"id":"abc","name":"Car`), 0o644); err != nil {
			t.Fatal(err)
		}
		wantStorefront(t, s, "cut", 2, http.StatusServiceUnavailable)
		if err := os.WriteFile(pk, good, 0o644); err != nil {
			t.Fatal(err)
		}
		wantStorefront(t, s, "fixed", 1, http.StatusOK)
	})

	t.Run("file that cannot be read", func(t *testing.T) {
		s, dir := twoGameStorefront(t)
		pk := filepath.Join(dir, "pk.json")
		wantStorefront(t, s, "healthy", 1, http.StatusOK)
		if err := os.Chmod(pk, 0); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { os.Chmod(pk, 0o644) })
		if f, err := os.Open(pk); err == nil {
			f.Close()
			t.Skip("running as a user that reads any file (root)")
		}
		// chmod keeps the date and the size; a new date is what an outside write leaves.
		later := time.Now().Add(2 * time.Second)
		if err := os.Chtimes(pk, later, later); err != nil {
			t.Fatal(err)
		}
		wantStorefront(t, s, "unreadable", 2, http.StatusServiceUnavailable)
		if err := os.Chmod(pk, 0o644); err != nil {
			t.Fatal(err)
		}
		wantStorefront(t, s, "readable again", 1, http.StatusOK)
	})
}
