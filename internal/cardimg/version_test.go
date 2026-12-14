package cardimg

import (
	"io"
	"os"
	"path/filepath"
	"testing"
	"time"

	"opdeals/internal/game"
	"opdeals/internal/logx"
)

func writeImages(t *testing.T, path, body string, mtime time.Time) {
	t.Helper()
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(path, mtime, mtime); err != nil {
		t.Fatal(err)
	}
}

// sync-up.sh -i replaces images.json on the volume and then calls the reload.
// If the upload keeps an old file time, the version the storefront keys its
// /img copies by did not move, and a card that just got art stayed on its
// cached 404 for up to 24 h. New content on Reload must always move it forward,
// and the new version must survive a restart.
func TestReloadWithNewContentMovesVersionEvenWithOldFileTime(t *testing.T) {
	path := filepath.Join(t.TempDir(), "images.json")
	served := time.Date(2026, 10, 10, 17, 56, 50, 0, time.UTC)
	writeImages(t, path, `{"SV3/118":""}`, served)
	log := logx.New(io.Discard)
	s := NewStore(path, nil, log, game.Pokemon().ImageURLRe, false)
	before := s.Version()
	if before != served.Unix() {
		t.Fatalf("version = %d, want %d", before, served.Unix())
	}

	// The upload lands with an even older time than the one already served.
	writeImages(t, path, `{"SV3/118":"https://repositorio.sbrauble.com/arquivos/in/pokemon/1/a.jpg"}`, served.Add(-48*time.Hour))
	if err := s.Reload(); err != nil {
		t.Fatal(err)
	}
	after := s.Version()
	if after <= before {
		t.Fatalf("version after reload with new art = %d, want > %d", after, before)
	}
	if u, ok := s.cached("SV3", "118"); !ok || u == "" {
		t.Fatalf("new art not served after reload: %q %v", u, ok)
	}

	restarted := NewStore(path, nil, log, game.Pokemon().ImageURLRe, false)
	if got := restarted.Version(); got < after {
		t.Fatalf("version after restart = %d, want >= %d", got, after)
	}
}

func TestReloadWithSameContentKeepsVersion(t *testing.T) {
	path := filepath.Join(t.TempDir(), "images.json")
	served := time.Date(2026, 10, 10, 17, 56, 50, 0, time.UTC)
	body := `{"SV3/118":"https://repositorio.sbrauble.com/arquivos/in/pokemon/1/a.jpg"}`
	writeImages(t, path, body, served)
	s := NewStore(path, nil, logx.New(io.Discard), game.Pokemon().ImageURLRe, false)
	if err := s.Reload(); err != nil {
		t.Fatal(err)
	}
	if got := s.Version(); got != served.Unix() {
		t.Fatalf("version after reload with same art = %d, want %d", got, served.Unix())
	}
}
