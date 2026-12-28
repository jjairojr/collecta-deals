package cardimg

import (
	"context"
	"errors"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// G1472 (M5 do QA): Warm devolve as cartas resolvidas, não as tentadas. As duas
// contas só se separam quando uma busca falha.

// failFetcher falha nas páginas que fail aponta. Na primeira busca, chama
// onFirst. Cada busca leva delay, como um servidor lento.
type failFetcher struct {
	calls   atomic.Int64
	delay   time.Duration
	fail    func(url string) bool
	onFirst func()
}

func (f *failFetcher) Get(ctx context.Context, url string) ([]byte, error) {
	if f.calls.Add(1) == 1 && f.onFirst != nil {
		f.onFirst()
	}
	time.Sleep(f.delay)
	if f.fail(url) {
		return nil, errors.New("página fora do ar")
	}
	return []byte(warmTestPage), nil
}

// Sem cancelamento: 3 de 6 buscas falham, e Warm conta só as 3 que deram certo.
func TestG1472WarmCountsOnlyResolvedWhenSomeFail(t *testing.T) {
	even := func(url string) bool {
		n := url[strings.LastIndex(url, "/")+1:]
		return (n[len(n)-1]-'0')%2 == 0
	}
	f := &failFetcher{fail: even}
	s := newWarmStore(t, f)
	items := warmItems(6)

	got := runWarm(t, s, context.Background(), items, 0)

	if c := f.calls.Load(); c != 6 {
		t.Fatalf("buscas = %d, quer 6", c)
	}
	if got.resolved != 3 || got.total != 6 {
		t.Fatalf("Warm = (%d, %d), quer (3, 6)", got.resolved, got.total)
	}
}

// Cancelado com a busca em andamento, e ela falha: Warm espera, mas não conta
// como resolvida. A carta do cache continua contada.
func TestG1472WarmCancelledCountsOnlyResolved(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	all := func(string) bool { return true }
	f := &failFetcher{delay: 50 * time.Millisecond, fail: all, onFirst: cancel}
	s := newWarmStore(t, f)
	items := warmItems(30)
	s.SeedMany("SV1", map[string]string{"001": "https://cdn.exemplo.test/001.jpg"})

	got := runWarm(t, s, ctx, items, 5*time.Millisecond)

	if c := f.calls.Load(); c < 1 || c >= int64(len(items)) {
		t.Fatalf("buscas = %d, quer entre 1 e %d", c, len(items)-1)
	}
	if got.resolved != 1 || got.total != 30 {
		t.Fatalf("Warm = (%d, %d), quer (1, 30): só a carta do cache resolveu", got.resolved, got.total)
	}
}
