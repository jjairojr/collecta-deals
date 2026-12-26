package api

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"opdeals/internal/cardimg"
	"opdeals/internal/game"
	"opdeals/internal/httpx"
	"opdeals/internal/logx"
	"opdeals/internal/tracking"
)

// G1216: /api/card-image answers 404 only when the art does not exist. A
// timeout, a block or a CDN failure answers 502 with no-store, and the whole
// handler has a ~10 s deadline.

type fetchFunc func(ctx context.Context, url string) ([]byte, error)

func (f fetchFunc) Get(ctx context.Context, url string) ([]byte, error) { return f(ctx, url) }

// cachedArt is the art URL the store already knows for OP10/045.
const cachedArt = "https://repositorio.sbrauble.com/arquivos/in/onepiece/op10-045.jpg"

func cardImageServer(t *testing.T, f cardimg.Fetcher) *Server {
	t.Helper()
	g := game.ByID("onepiece")
	log := logx.New(io.Discard)
	st := cardimg.NewStore(filepath.Join(t.TempDir(), "images.json"), f, log, g.ImageURLRe, g.UniqueCardNumbers)
	st.SeedMany("OP10", map[string]string{"045": cachedArt})
	gs := &GameStack{Game: g, Track: tracking.NewStore(t.TempDir(), log), Cardimg: st}
	return &Server{defaultGame: "onepiece", games: map[string]*GameStack{"onepiece": gs}}
}

func getCardImage(s *Server, query string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	s.handleCardImage(rec, httptest.NewRequest(http.MethodGet, "/api/card-image?"+query, nil))
	return rec
}

// originFetcher sends every URL to one test origin, keeping only the path, with
// the real httpx client, so 404/410/5xx come back as the server sees them live.
func originFetcher(t *testing.T, h http.HandlerFunc) cardimg.Fetcher {
	t.Helper()
	srv := httptest.NewServer(h)
	t.Cleanup(srv.Close)
	c, err := httpx.New(5 * time.Second)
	if err != nil {
		t.Fatal(err)
	}
	return fetchFunc(func(ctx context.Context, raw string) ([]byte, error) {
		u, err := url.Parse(raw)
		if err != nil {
			return nil, err
		}
		return c.Get(ctx, srv.URL+u.RequestURI())
	})
}

func TestCardImageTemporaryFailureIs502NoStore(t *testing.T) {
	for name, cause := range map[string]error{
		"prazo":             context.DeadlineExceeded,
		"conexão cortada":   errors.New("read tcp: connection reset by peer"),
		"bloqueio da CDN":   fmt.Errorf("GET %s: %w", cachedArt, httpx.ErrBlocked),
		"CDN 502 (texto)":   errors.New("GET " + cachedArt + ": status 502"),
		"liga indisponível": errors.New("flaresolverr: timeout"),
	} {
		t.Run(name, func(t *testing.T) {
			s := cardImageServer(t, fetchFunc(func(context.Context, string) ([]byte, error) { return nil, cause }))
			rec := getCardImage(s, "set=OP10&number=045")
			if rec.Code != http.StatusBadGateway {
				t.Fatalf("status = %d (%q), want 502: a card with art must not look like one without", rec.Code, rec.Body.String())
			}
			if got := rec.Header().Get("Cache-Control"); got != "no-store" {
				t.Errorf("Cache-Control = %q, want no-store", got)
			}
		})
	}
}

func TestCardImageTemporaryFailureOnProductIDIs502(t *testing.T) {
	s := cardImageServer(t, fetchFunc(func(context.Context, string) ([]byte, error) {
		return nil, context.DeadlineExceeded
	}))
	rec := getCardImage(s, "set=OP99&number=001&productID=656656")
	if rec.Code != http.StatusBadGateway {
		t.Fatalf("status = %d, want 502", rec.Code)
	}
}

func TestCardImageFallsBackToProductIDAfterTemporaryFailure(t *testing.T) {
	s := cardImageServer(t, fetchFunc(func(_ context.Context, u string) ([]byte, error) {
		if strings.Contains(u, "tcgplayer") {
			return []byte("jpeg"), nil
		}
		return nil, context.DeadlineExceeded
	}))
	rec := getCardImage(s, "set=OP10&number=045&productID=656656")
	if rec.Code != http.StatusOK || rec.Body.String() != "jpeg" {
		t.Fatalf("status = %d body %q, want the TCGplayer art", rec.Code, rec.Body.String())
	}
}

func TestCardImageMissingArtStays404(t *testing.T) {
	art := originFetcher(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/arquivos/in/onepiece/op10-045.jpg":
			http.Error(w, "gone", http.StatusGone)
		case "/cards/sem-imagem":
			io.WriteString(w, "<html>página sem foto</html>")
		default:
			http.NotFound(w, r)
		}
	})
	for name, query := range map[string]string{
		"arte guardada some da CDN (410)": "set=OP10&number=045",
		"TCGplayer sem a imagem (404)":    "set=OP99&number=001&productID=656656",
		"página da Liga sem foto":         "set=OP99&number=002&url=" + url.QueryEscape("https://www.ligaonepiece.com.br/cards/sem-imagem"),
		"página da Liga 404":              "set=OP99&number=003&url=" + url.QueryEscape("https://www.ligaonepiece.com.br/cards/nao-existe"),
		"carta desconhecida":              "set=ZZ99&number=999",
	} {
		t.Run(name, func(t *testing.T) {
			rec := getCardImage(cardImageServer(t, art), query)
			if rec.Code != http.StatusNotFound {
				t.Fatalf("status = %d (%q), want 404", rec.Code, rec.Body.String())
			}
		})
	}
}

func TestCardImageServesArt(t *testing.T) {
	art := originFetcher(t, func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, "jpeg") })
	rec := getCardImage(cardImageServer(t, art), "set=OP10&number=045")
	if rec.Code != http.StatusOK || rec.Body.String() != "jpeg" {
		t.Fatalf("status = %d body %q", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Cache-Control"); got != "public, max-age=86400" {
		t.Errorf("Cache-Control = %q", got)
	}
}

func TestCardImageHasDeadline(t *testing.T) {
	var deadline time.Time
	var hasDeadline bool
	s := cardImageServer(t, fetchFunc(func(ctx context.Context, _ string) ([]byte, error) {
		deadline, hasDeadline = ctx.Deadline()
		return nil, context.DeadlineExceeded
	}))
	start := time.Now()
	rec := getCardImage(s, "set=OP10&number=045")
	if !hasDeadline {
		t.Fatal("the art fetch has no deadline: a slow CDN holds the request for minutes")
	}
	if left := deadline.Sub(start); left < 5*time.Second || left > 12*time.Second {
		t.Errorf("deadline %v after the request, want about 10 s", left)
	}
	if rec.Code != http.StatusBadGateway {
		t.Errorf("status = %d after the deadline, want 502", rec.Code)
	}
}
