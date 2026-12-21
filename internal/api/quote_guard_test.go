package api

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"opdeals/internal/shipping"
)

// countingQuoter conta quantas vezes a transportadora foi chamada.
type countingQuoter struct {
	inner shipping.Quoter
	mu    sync.Mutex
	n     int
}

func (q *countingQuoter) Quote(ctx context.Context, from, to string, products []shipping.Product) ([]shipping.Service, error) {
	q.mu.Lock()
	q.n++
	q.mu.Unlock()
	return q.inner.Quote(ctx, from, to, products)
}

func (q *countingQuoter) calls() int {
	q.mu.Lock()
	defer q.mu.Unlock()
	return q.n
}

// quoteGuarded liga o cache no servidor de teste, com relógio de mentira.
func quoteGuarded(t *testing.T) (*checkoutFixture, *countingQuoter, *time.Time, *[]string) {
	t.Helper()
	f := checkoutServer(t)
	cq := &countingQuoter{inner: f.quoter}
	f.s.Checkout.Quoter = cq
	now := time.Date(2026, 12, 21, 12, 0, 0, 0, time.UTC)
	var logs []string
	f.s.quotes = newQuoteGuard(func(format string, args ...any) {
		logs = append(logs, "[CHECKOUT] "+strings.TrimSpace(fmt.Sprintf(format, args...)))
	})
	f.s.quotes.now = func() time.Time { return now }
	return f, cq, &now, &logs
}

func (f *checkoutFixture) quote(t *testing.T, body any) (int, string) {
	t.Helper()
	var code int
	var out string
	captureStdout(t, func() {
		r := f.do(t, http.MethodPost, "/api/shipping/quote", body, storefrontHeaders())
		code, out = r.Code, r.Body.String()
	})
	return code, out
}

// O servidor de verdade sai com o cache ligado.
func TestNewTurnsQuoteCacheOn(t *testing.T) {
	if s := New("", nil, "", nil, nil, nil, true, ""); s.quotes == nil {
		t.Fatal("New sem cache da cotação")
	}
}

// Frete de SP e de GO: a resposta com cache (nova e do cache) é idêntica, byte a
// byte, à do servidor sem cache.
func TestQuoteCacheSameAsNoCache(t *testing.T) {
	for _, cep := range []string{"01310-100", "74180-015"} {
		t.Run(cep, func(t *testing.T) {
			plain := checkoutServer(t)
			_, want := plain.quote(t, quoteBody(cep, 2))
			f, cq, _, _ := quoteGuarded(t)
			for i := 0; i < 2; i++ {
				code, got := f.quote(t, quoteBody(cep, 2))
				if code != http.StatusOK || got != want {
					t.Fatalf("vez %d: status %d\ncom cache: %s\nsem cache: %s", i+1, code, got, want)
				}
			}
			if cq.calls() != 1 {
				t.Fatalf("a segunda não veio do cache: %d chamadas", cq.calls())
			}
		})
	}
}

// A mesma cotação em 10 minutos vem do cache, idêntica byte a byte à nova; outra
// quantidade, outro CEP ou 10 minutos depois perguntam de novo. A forma de pagamento
// não muda o pacote: usa o cache, e o frete grátis é refeito fora dele.
func TestQuoteCacheSameReply(t *testing.T) {
	f, cq, now, _ := quoteGuarded(t)
	_, fresh := f.quote(t, quoteBody("01310-100", 1))
	*now = now.Add(9 * time.Minute)
	code, cached := f.quote(t, quoteBody("01310-100", 1))
	if code != http.StatusOK || cached != fresh || cq.calls() != 1 {
		t.Fatalf("cache: status %d, chamadas %d\nnova:  %s\ncache: %s", code, cq.calls(), fresh, cached)
	}
	f.quote(t, quoteBody("01310-100", 2))
	if cq.calls() != 2 {
		t.Fatalf("outra quantidade usou o cache: %d chamadas", cq.calls())
	}
	pix := quoteBody("01310-100", 1)
	pix["paymentMethod"] = "pix"
	if code, _ := f.quote(t, pix); code != http.StatusOK || cq.calls() != 2 {
		t.Fatalf("pix com o mesmo pacote: status %d, %d chamadas", code, cq.calls())
	}
	f.quote(t, quoteBody("74180-015", 1))
	if cq.calls() != 3 {
		t.Fatalf("outro CEP usou o cache: %d chamadas", cq.calls())
	}
	*now = now.Add(time.Minute + time.Second)
	_, again := f.quote(t, quoteBody("01310-100", 1))
	if cq.calls() != 4 || again != fresh {
		t.Fatalf("10 minutos depois: %d chamadas\n%s", cq.calls(), again)
	}
}

// Cada resposta do teste de antes (quote_reply_test) sai igual com o cache ligado,
// na primeira e na segunda vez.
func TestQuoteCacheKeepsGoldenReplies(t *testing.T) {
	for _, c := range quoteCases {
		t.Run(c.name, func(t *testing.T) {
			f, _, _, _ := quoteGuarded(t)
			if c.prep != nil {
				c.prep(f)
			}
			for i := 0; i < 2; i++ {
				code, got := f.quote(t, c.body)
				if code != c.status || strings.TrimSuffix(got, "\n") != c.reply {
					t.Fatalf("vez %d: status %d (quer %d)\nresposta: %s\nquer:     %s", i+1, code, c.status, got, c.reply)
				}
			}
		})
	}
}

// Quem recebe a cotação do cache pode mexer nela (o frete grátis mexe) sem estragar
// o que está guardado.
func TestQuoteCacheReturnsCopy(t *testing.T) {
	g := newQuoteGuard(nil)
	q := &fakeQuoter{}
	first, _ := g.quote(context.Background(), q, "01001000", "01310100", nil)
	first[0].PriceBRL = 0
	second, _ := g.quote(context.Background(), q, "01001000", "01310100", nil)
	if second[0].PriceBRL != 12 {
		t.Fatalf("o cache guardou a mudança de quem chamou: %+v", second[0])
	}
}

// Falha da transportadora e CEP recusado não entram no cache: a próxima cotação
// pergunta de novo e, voltando a transportadora, a resposta é a nova.
func TestQuoteCarrierErrorNotCached(t *testing.T) {
	for name, err := range map[string]error{
		"transportadora": errors.New("melhor envio: HTTP 500: fora do ar"),
		"limite_429":     errors.New("melhor envio: HTTP 429: Too Many Attempts"),
		"cep_recusado":   shipping.ErrCEP,
	} {
		t.Run(name, func(t *testing.T) {
			f, cq, _, _ := quoteGuarded(t)
			f.quoter.err = err
			_, failed := f.quote(t, quoteBody("01310-100", 1))
			f.quote(t, quoteBody("01310-100", 1))
			if cq.calls() != 2 {
				t.Fatalf("erro foi ao cache: %d chamadas", cq.calls())
			}
			f.quoter.err = nil
			_, ok := f.quote(t, quoteBody("01310-100", 1))
			if cq.calls() != 3 || ok == failed || !strings.Contains(ok, `"name":"SEDEX"`) {
				t.Fatalf("depois do erro: %d chamadas\n%s", cq.calls(), ok)
			}
			f.quote(t, quoteBody("01310-100", 1))
			if cq.calls() != 3 {
				t.Fatalf("a boa não foi ao cache: %d chamadas", cq.calls())
			}
		})
	}
}

// Sem limite por IP (decisão do CEO, G896): 100 cotações seguidas passam.
func TestQuoteNoLimit(t *testing.T) {
	f, _, _, _ := quoteGuarded(t)
	for i := 0; i < 100; i++ {
		if code, out := f.quote(t, quoteBody("01310-100", 1+i%5)); code != http.StatusOK {
			t.Fatalf("cotação %d: %d %s", i+1, code, out)
		}
	}
}

var ipInLog = regexp.MustCompile(`\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}`)

// O log só tem a contagem da hora: sem CEP e sem IP.
func TestQuoteCacheLogOnlyCounts(t *testing.T) {
	f, _, now, logs := quoteGuarded(t)
	for i := 0; i < 32; i++ {
		f.quote(t, quoteBody("74180-015", 1))
	}
	*now = now.Add(time.Hour)
	f.quote(t, quoteBody("74180-015", 1))
	want := "[CHECKOUT] frete na última hora: 1 cotações novas, 31 do cache"
	if len(*logs) != 1 || (*logs)[0] != want {
		t.Fatalf("log:\n%s\nquer:\n%s", strings.Join(*logs, "\n"), want)
	}
	for _, line := range *logs {
		if cepInLog.MatchString(line) || ipInLog.MatchString(line) {
			t.Fatalf("log com CEP ou IP: %q", line)
		}
	}
}
