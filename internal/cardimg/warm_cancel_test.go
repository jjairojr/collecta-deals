package cardimg

import (
	"context"
	"fmt"
	"io"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"opdeals/internal/game"
	"opdeals/internal/logx"
)

// G1472: o break dentro do select de Warm só saía do select. Com o contexto
// cancelado, o laço seguia e mandava uma busca para cada carta que faltava.

const warmTestPage = `<img src="//repositorio.sbrauble.com/arquivos/in/pokemon_bkp/cd/700/6810f63a66a9f-g7hu2-24bo6-03670ba8f67d0ef732dfa5ddf8068a49.jpg">`

// warmFetcher conta as buscas. Na primeira, chama onFirst. Cada busca leva
// delay e não olha o contexto, como um servidor lento.
type warmFetcher struct {
	calls, finished atomic.Int64
	delay           time.Duration
	onFirst         func()
}

func (f *warmFetcher) Get(ctx context.Context, url string) ([]byte, error) {
	if f.calls.Add(1) == 1 && f.onFirst != nil {
		f.onFirst()
	}
	time.Sleep(f.delay)
	f.finished.Add(1)
	return []byte(warmTestPage), nil
}

func warmItems(n int) []Item {
	items := make([]Item, n)
	for i := range items {
		num := fmt.Sprintf("%03d", i+1)
		items[i] = Item{Set: "SV1", Number: num, PageURL: "https://exemplo.test/" + num}
	}
	return items
}

func newWarmStore(t *testing.T, f Fetcher) *Store {
	t.Helper()
	path := filepath.Join(t.TempDir(), "images.json")
	return NewStore(path, f, logx.New(io.Discard), game.Pokemon().ImageURLRe, false)
}

type warmResult struct{ resolved, total int }

func runWarm(t *testing.T, s *Store, ctx context.Context, items []Item, interval time.Duration) warmResult {
	t.Helper()
	out := make(chan warmResult, 1)
	go func() {
		r, n := s.Warm(ctx, items, 1, interval)
		out <- warmResult{r, n}
	}()
	select {
	case r := <-out:
		return r
	case <-time.After(5 * time.Second):
		t.Fatal("Warm não parou depois do cancelamento")
	}
	return warmResult{}
}

// Cancelado enquanto espera a vez do ticker: nenhuma busca sai, e a carta que
// já estava no cache continua contada.
func TestG1472WarmStopsWhenCancelledWhileWaiting(t *testing.T) {
	f := &warmFetcher{}
	s := newWarmStore(t, f)
	items := warmItems(20)
	s.SeedMany("SV1", map[string]string{"001": "https://cdn.exemplo.test/001.jpg"})

	ctx, cancel := context.WithCancel(context.Background())
	// O ticker de 1 h nunca bate no teste: Warm fica parado no select da
	// carta 002 até o cancelamento.
	time.AfterFunc(30*time.Millisecond, cancel)
	got := runWarm(t, s, ctx, items, time.Hour)

	if c := f.calls.Load(); c != 0 {
		t.Fatalf("buscas depois do cancelamento = %d, quer 0", c)
	}
	if got.resolved != 1 || got.total != 20 {
		t.Fatalf("Warm = (%d, %d), quer (1, 20)", got.resolved, got.total)
	}
}

// Cancelado com uma busca em andamento: Warm espera essa busca acabar antes de
// devolver, conta o que ela resolveu e não manda as outras 29.
func TestG1472WarmWaitsInFlightThenStops(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	f := &warmFetcher{delay: 50 * time.Millisecond, onFirst: cancel}
	s := newWarmStore(t, f)
	items := warmItems(30)

	got := runWarm(t, s, ctx, items, 5*time.Millisecond)
	finishedAtReturn := f.finished.Load()
	calledAtReturn := f.calls.Load()
	time.Sleep(200 * time.Millisecond)

	if c := f.calls.Load(); c != calledAtReturn {
		t.Fatalf("busca nova depois de Warm devolver: %d → %d", calledAtReturn, c)
	}
	if finishedAtReturn != calledAtReturn {
		t.Fatalf("Warm devolveu com busca em andamento: %d começaram, %d acabaram", calledAtReturn, finishedAtReturn)
	}
	// O select escolhe ao acaso quando o ticker e o cancelamento estão prontos
	// juntos, então pode sair mais de uma busca, mas nunca a lista toda.
	if calledAtReturn < 1 || calledAtReturn >= int64(len(items)) {
		t.Fatalf("buscas = %d, quer entre 1 e %d", calledAtReturn, len(items)-1)
	}
	if int64(got.resolved) != calledAtReturn || got.total != 30 {
		t.Fatalf("Warm = (%d, %d), quer (%d, 30)", got.resolved, got.total, calledAtReturn)
	}
}
