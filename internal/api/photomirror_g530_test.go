package api

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"opdeals/internal/trades"
)

func pngBytes(t *testing.T) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 4, 4))); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

// outsidePhotoHost serves a png at /ok.png, an HTML page at /page, a body over
// 10 MB at /huge, and counts how often each path is asked for.
type hitCounter struct {
	mu sync.Mutex
	n  map[string]int
}

func (h *hitCounter) get(p string) int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.n[p]
}

func outsidePhotoHost(t *testing.T) (*httptest.Server, *hitCounter) {
	t.Helper()
	hits := &hitCounter{n: map[string]int{}}
	img := pngBytes(t)
	ts := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.mu.Lock()
		hits.n[r.URL.Path]++
		hits.mu.Unlock()
		switch r.URL.Path {
		case "/ok.png":
			w.Write(img)
		case "/page":
			w.Write([]byte("<!doctype html><html><body>not found</body></html>"))
		case "/huge":
			w.Write(img)
			w.Write(make([]byte, maxPhotoBytes))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(ts.Close)
	return ts, hits
}

func mirrorServer(t *testing.T, ts *httptest.Server) (*Server, *trades.Store) {
	t.Helper()
	s, store := storefrontServer(t)
	s.PhotoDir = t.TempDir()
	s.photoMirror.client = ts.Client()
	return s, store
}

func catalogImageG530(t *testing.T, s *Server) string {
	t.Helper()
	rec := httptest.NewRecorder()
	s.handleStorefront(rec, httptest.NewRequest(http.MethodGet, "/api/storefront", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d", rec.Code)
	}
	var resp storefrontResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if len(resp.Items) != 1 {
		t.Fatalf("expected 1 item, got %d", len(resp.Items))
	}
	return resp.Items[0].ImageURL
}

func listWithImage(t *testing.T, store *trades.Store, img string) string {
	t.Helper()
	tr, err := store.Add(trades.Trade{Kind: "sealed", Name: "Strong Pack", Qty: 1, BuyBRL: 10, Status: "holding"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.SetListings(map[string]trades.Listing{tr.ID: {AskBRL: 50, Listed: true, ImageURL: img}}); err != nil {
		t.Fatal(err)
	}
	return tr.ID
}

// The catalog serves an outside photo from our own folder after one read, and
// the ledger keeps the address the seller pasted.
func TestStorefrontCopiesOutsidePhotoG530(t *testing.T) {
	ts, hits := outsidePhotoHost(t)
	s, store := mirrorServer(t, ts)
	outside := ts.URL + "/ok.png"
	id := listWithImage(t, store, outside)

	if got := catalogImageG530(t, s); got != outside {
		t.Fatalf("first read must still show the outside photo while the copy runs, got %q", got)
	}
	s.background.Wait()

	got := catalogImageG530(t, s)
	want := "http://example.com" + itemPhotosPath + mirrorFileBase(outside) + ".png"
	if got != want {
		t.Fatalf("second read = %q, want our copy %q", got, want)
	}
	saved, err := os.ReadFile(filepath.Join(s.PhotoDir, mirrorFileBase(outside)+".png"))
	if err != nil || !bytes.Equal(saved, pngBytes(t)) {
		t.Fatalf("copy on disk wrong: %v", err)
	}
	catalogImageG530(t, s)
	s.background.Wait()
	if hits.get("/ok.png") != 1 {
		t.Fatalf("outside photo fetched %d times, want 1", hits.get("/ok.png"))
	}

	all, _ := store.List()
	for _, tr := range all {
		if tr.ID == id && tr.ImageURL != outside {
			t.Fatalf("ledger image changed to %q", tr.ImageURL)
		}
	}
	entries, _ := os.ReadDir(s.PhotoDir)
	if len(entries) != 1 {
		t.Fatalf("photo dir has %d files, want only the copy", len(entries))
	}
}

// A copy made before a restart is found again by its name, with no download.
func TestStorefrontFindsCopyAfterRestartG530(t *testing.T) {
	ts, hits := outsidePhotoHost(t)
	s, store := mirrorServer(t, ts)
	outside := ts.URL + "/ok.png"
	listWithImage(t, store, outside)
	name := mirrorFileBase(outside) + ".jpg"
	if err := os.WriteFile(filepath.Join(s.PhotoDir, name), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := catalogImageG530(t, s); !strings.HasSuffix(got, itemPhotosPath+name) {
		t.Fatalf("got %q, want the existing copy", got)
	}
	s.background.Wait()
	if hits.get("/ok.png") != 0 {
		t.Fatal("existing copy must not be downloaded again")
	}
}

// Anything that is not a real photo up to 10 MB is never saved, the outside
// address stays, and a failure is not retried on every catalog read.
func TestStorefrontRefusesBadOutsidePhotoG530(t *testing.T) {
	for _, p := range []string{"/page", "/huge", "/missing"} {
		t.Run(p, func(t *testing.T) {
			ts, hits := outsidePhotoHost(t)
			s, store := mirrorServer(t, ts)
			outside := ts.URL + p
			listWithImage(t, store, outside)
			for i := 0; i < 3; i++ {
				if got := catalogImageG530(t, s); got != outside {
					t.Fatalf("read %d = %q, want the outside address kept", i, got)
				}
				s.background.Wait()
			}
			if hits.get(p) != 1 {
				t.Fatalf("fetched %d times, want 1 inside the retry hour", hits.get(p))
			}
			if entries, _ := os.ReadDir(s.PhotoDir); len(entries) != 0 {
				t.Fatalf("photo dir has %d files, want none", len(entries))
			}
		})
	}
}

// Our own photos, relative paths, hosts the site already proxies and plain
// http are left alone, and so is everything when there is no photo folder.
func TestMirrorLeavesOwnAndProxiedPhotosG530(t *testing.T) {
	s := &Server{PhotoDir: t.TempDir()}
	for _, raw := range []string{
		"",
		"/api/item-photos/abc-1234.jpg",
		"https://repositorio.sbrauble.com/arquivos/up/x.jpg",
		"https://http2.mlstatic.com/D_NQ_NP_x.webp",
		"http://lojista.gemacessorios.com.br/x.jpg",
	} {
		if got := s.mirroredPhotoURL(raw); got != raw {
			t.Fatalf("%q became %q", raw, got)
		}
	}
	s.background.Wait()
	if len(s.photoMirror.tried) != 0 {
		t.Fatalf("no copy should have started, got %v", s.photoMirror.tried)
	}
	none := &Server{}
	if got := none.mirroredPhotoURL("https://i.ebayimg.com/x.jpg"); got != "https://i.ebayimg.com/x.jpg" {
		t.Fatalf("without a photo folder got %q", got)
	}
}
