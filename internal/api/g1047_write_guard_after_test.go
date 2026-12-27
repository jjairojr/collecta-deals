package api

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// G1047: o 2º toque com o mesmo código enquanto o 1º grava. O teste não depende da
// ordem das tarefas: o relógio do guarda avisa quando o 2º já pegou a espera (a 2ª
// chamada do relógio é a do claim do 2º, feita enquanto o 1º está preso na rota).
// Depois disso o 2º só pode sair pela espera, seja qual for a ordem do resto.

type afterRig struct {
	s       *Server
	h       http.Handler
	mu      sync.Mutex
	runs    int
	started chan struct{}
	hold    chan struct{}
	claimed chan struct{}
	once    sync.Once
}

func newAfterRig(t *testing.T, timeout time.Duration) *afterRig {
	t.Helper()
	g := &afterRig{s: guardServer(t), started: make(chan struct{}), hold: make(chan struct{}), claimed: make(chan struct{})}
	g.s.writes.timeout = timeout
	var clocks atomic.Int32
	g.s.writes.now = func() time.Time {
		if clocks.Add(1) == 2 {
			close(g.claimed)
		}
		return time.Now()
	}
	g.h = g.s.guardWrites(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		g.mu.Lock()
		g.runs++
		first := g.runs == 1
		g.mu.Unlock()
		if first {
			close(g.started)
			<-g.hold
		}
		_, _ = w.Write([]byte("gravado"))
	}))
	t.Cleanup(g.release)
	return g
}

func (g *afterRig) release() { g.once.Do(func() { close(g.hold) }) }

func (g *afterRig) send(ctx context.Context) <-chan *httptest.ResponseRecorder {
	out := make(chan *httptest.ResponseRecorder, 1)
	req := httptest.NewRequestWithContext(ctx, http.MethodPost, "/api/expenses", nil)
	for k, v := range writeHeaders(codeA, "1") {
		req.Header.Set(k, v)
	}
	go func() {
		rec := httptest.NewRecorder()
		g.h.ServeHTTP(rec, req)
		out <- rec
	}()
	return out
}

func (g *afterRig) routeRuns() int {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.runs
}

func waitRec(t *testing.T, ch <-chan *httptest.ResponseRecorder, what string) *httptest.ResponseRecorder {
	t.Helper()
	select {
	case rec := <-ch:
		return rec
	case <-time.After(5 * time.Second):
		t.Fatalf("%s não respondeu", what)
		return nil
	}
}

func waitSignal(t *testing.T, ch <-chan struct{}, what string) {
	t.Helper()
	select {
	case <-ch:
	case <-time.After(5 * time.Second):
		t.Fatalf("%s não aconteceu", what)
	}
}

// startTwo prende a 1ª na rota e espera o claim da 2ª.
func (g *afterRig) startTwo(t *testing.T, second context.Context) (first, other <-chan *httptest.ResponseRecorder) {
	t.Helper()
	first = g.send(context.Background())
	waitSignal(t, g.started, "a 1ª gravação começar")
	other = g.send(second)
	waitSignal(t, g.claimed, "a 2ª chegar ao guarda")
	return first, other
}

func TestG1047SecondTouchWaitsAndGetsTheSameAnswer(t *testing.T) {
	g := newAfterRig(t, time.Minute)
	first, second := g.startTwo(t, context.Background())
	select {
	case rec := <-second:
		t.Fatalf("a 2ª respondeu antes de a 1ª terminar: %d %s", rec.Code, rec.Body)
	default:
	}
	g.release()
	a, b := waitRec(t, first, "a 1ª"), waitRec(t, second, "a 2ª")
	if a.Code != http.StatusOK || a.Body.String() != "gravado" {
		t.Fatalf("1ª = %d %s", a.Code, a.Body)
	}
	if b.Code != http.StatusOK || b.Body.String() != "gravado" {
		t.Fatalf("2ª = %d %s, quero a mesma resposta da 1ª", b.Code, b.Body)
	}
	if n := g.routeRuns(); n != 1 {
		t.Fatalf("a rota rodou %d vezes, quero 1", n)
	}
}

func TestG1047SecondTouchTimesOutAsUnknown(t *testing.T) {
	g := newAfterRig(t, 50*time.Millisecond)
	first, second := g.startTwo(t, context.Background())
	// A 1ª segue presa: a 2ª só pode sair pelo tempo esgotado.
	b := waitRec(t, second, "a 2ª")
	if b.Code != http.StatusConflict || messageOf(b) != writeUnknown {
		t.Fatalf("tempo esgotado = %d %s, quero 409 %q", b.Code, b.Body, writeUnknown)
	}
	g.release()
	if a := waitRec(t, first, "a 1ª"); a.Code != http.StatusOK || a.Body.String() != "gravado" {
		t.Fatalf("1ª = %d %s", a.Code, a.Body)
	}
	if n := g.routeRuns(); n != 1 {
		t.Fatalf("a rota rodou %d vezes, quero 1", n)
	}
}

func TestG1047SecondBrowserLeavesAsUnknown(t *testing.T) {
	g := newAfterRig(t, time.Minute)
	gone, leave := context.WithCancel(context.Background())
	defer leave()
	first, second := g.startTwo(t, gone)
	leave()
	b := waitRec(t, second, "a 2ª, depois de o navegador sair")
	if b.Code != http.StatusConflict || messageOf(b) != writeUnknown {
		t.Fatalf("navegador saiu = %d %s, quero 409 %q", b.Code, b.Body, writeUnknown)
	}
	g.release()
	if a := waitRec(t, first, "a 1ª"); a.Code != http.StatusOK || a.Body.String() != "gravado" {
		t.Fatalf("a 1ª precisa terminar: %d %s", a.Code, a.Body)
	}
	if n := g.routeRuns(); n != 1 {
		t.Fatalf("a rota rodou %d vezes, quero 1", n)
	}
}
