package api

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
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

// quoteGuarded liga o cache e o limite no servidor de teste, com relógio de mentira.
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

func buyerHeaders(ip string) map[string]string {
	h := storefrontHeaders()
	h[draftBuyerIP] = ip
	return h
}

func (f *checkoutFixture) quote(t *testing.T, body any, ip string) (int, string, http.Header) {
	t.Helper()
	var code int
	var out string
	var hdr http.Header
	captureStdout(t, func() {
		r := f.do(t, http.MethodPost, "/api/shipping/quote", body, buyerHeaders(ip))
		code, out, hdr = r.Code, r.Body.String(), r.Header()
	})
	return code, out, hdr
}

// O servidor de verdade sai com o cache e o limite ligados.
func TestNewTurnsQuoteGuardOn(t *testing.T) {
	if s := New("", nil, "", nil, nil, nil, true, ""); s.quotes == nil {
		t.Fatal("New sem cache e limite da cotação")
	}
}

// A mesma cotação em 10 minutos vem do cache, idêntica byte a byte à nova; outro
// pacote, outro CEP ou 10 minutos depois perguntam de novo. A forma de pagamento não
// muda o pacote: usa o cache, e o frete grátis é refeito fora dele.
func TestQuoteCacheSameReply(t *testing.T) {
	f, cq, now, _ := quoteGuarded(t)
	_, fresh, _ := f.quote(t, quoteBody("01310-100", 1), "10.0.0.1")
	*now = now.Add(9 * time.Minute)
	code, cached, _ := f.quote(t, quoteBody("01310-100", 1), "10.0.0.2")
	if code != http.StatusOK || cached != fresh || cq.calls() != 1 {
		t.Fatalf("cache: status %d, chamadas %d\nnova:  %s\ncache: %s", code, cq.calls(), fresh, cached)
	}
	f.quote(t, quoteBody("01310-100", 2), "10.0.0.1")
	if cq.calls() != 2 {
		t.Fatalf("outra quantidade usou o cache: %d chamadas", cq.calls())
	}
	pix := quoteBody("01310-100", 1)
	pix["paymentMethod"] = "pix"
	if code, _, _ := f.quote(t, pix, "10.0.0.1"); code != http.StatusOK || cq.calls() != 2 {
		t.Fatalf("pix com o mesmo pacote: status %d, %d chamadas", code, cq.calls())
	}
	f.quote(t, quoteBody("74180-015", 1), "10.0.0.1")
	if cq.calls() != 3 {
		t.Fatalf("outro CEP usou o cache: %d chamadas", cq.calls())
	}
	*now = now.Add(time.Minute + time.Second)
	_, again, _ := f.quote(t, quoteBody("01310-100", 1), "10.0.0.1")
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
				code, got, _ := f.quote(t, c.body, "10.0.0.1")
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
		"cep_recusado":   shipping.ErrCEP,
	} {
		t.Run(name, func(t *testing.T) {
			f, cq, _, _ := quoteGuarded(t)
			f.quoter.err = err
			_, failed, _ := f.quote(t, quoteBody("01310-100", 1), "10.0.0.1")
			f.quote(t, quoteBody("01310-100", 1), "10.0.0.1")
			if cq.calls() != 2 {
				t.Fatalf("erro foi ao cache: %d chamadas", cq.calls())
			}
			f.quoter.err = nil
			_, ok, _ := f.quote(t, quoteBody("01310-100", 1), "10.0.0.1")
			if cq.calls() != 3 || ok == failed || !strings.Contains(ok, `"name":"SEDEX"`) {
				t.Fatalf("depois do erro: %d chamadas\n%s", cq.calls(), ok)
			}
			f.quote(t, quoteBody("01310-100", 1), "10.0.0.1")
			if cq.calls() != 3 {
				t.Fatalf("a boa não foi ao cache: %d chamadas", cq.calls())
			}
		})
	}
}

// 30 por minuto por IP: a 31ª toma 429 com Retry-After, a do cache também conta, o
// outro IP passa e, virado o minuto, volta a passar.
func TestQuoteLimitPerMinute(t *testing.T) {
	f, cq, now, _ := quoteGuarded(t)
	for i := 0; i < quotesPerMinute; i++ {
		if code, out, _ := f.quote(t, quoteBody("01310-100", 1), "10.0.0.1"); code != http.StatusOK {
			t.Fatalf("cotação %d: %d %s", i+1, code, out)
		}
	}
	if cq.calls() != 1 {
		t.Fatalf("a mesma cotação foi à transportadora %d vezes", cq.calls())
	}
	*now = now.Add(20 * time.Second)
	code, out, hdr := f.quote(t, quoteBody("04538-132", 1), "10.0.0.1")
	if code != http.StatusTooManyRequests || strings.TrimSpace(out) != `{"error":"muitas_cotacoes"}` {
		t.Fatalf("31ª: %d %s", code, out)
	}
	if hdr.Get("Retry-After") != "40" {
		t.Fatalf("Retry-After %q, quer 40", hdr.Get("Retry-After"))
	}
	if cq.calls() != 1 {
		t.Fatal("a recusada foi à transportadora")
	}
	if code, _, _ := f.quote(t, quoteBody("01310-100", 1), "10.0.0.2"); code != http.StatusOK {
		t.Fatalf("outro IP: %d", code)
	}
	*now = now.Add(40 * time.Second)
	if code, _, _ := f.quote(t, quoteBody("01310-100", 1), "10.0.0.1"); code != http.StatusOK {
		t.Fatalf("minuto seguinte: %d", code)
	}
}

// Sem CEP não é cotação: não conta. 10 trocas de CEP no minuto passam.
func TestQuoteLimitCountsOnlyQuotesWithCEP(t *testing.T) {
	f, _, _, _ := quoteGuarded(t)
	for i := 0; i < quotesPerMinute+5; i++ {
		if code, _, _ := f.quote(t, quoteBody("", 1), "10.0.0.1"); code != http.StatusOK {
			t.Fatalf("sem CEP %d: %d", i+1, code)
		}
	}
	for i := 0; i < 10; i++ {
		cep := "0131010" + strconv.Itoa(i)
		if code, _, _ := f.quote(t, quoteBody(cep, 1), "10.0.0.1"); code != http.StatusOK {
			t.Fatalf("troca de CEP %d: %d", i+1, code)
		}
	}
}

// 300 por hora por IP, mesmo sem passar de 30 no minuto.
func TestQuoteLimitPerHour(t *testing.T) {
	f, _, now, _ := quoteGuarded(t)
	for i := 0; i < quotesPerHour; i++ {
		if i > 0 && i%quotesPerMinute == 0 {
			*now = now.Add(time.Minute)
		}
		if code, _, _ := f.quote(t, quoteBody("01310-100", 1), "10.0.0.1"); code != http.StatusOK {
			t.Fatalf("cotação %d: %d", i+1, code)
		}
	}
	*now = now.Add(time.Minute) // 10 minutos desde a primeira
	code, _, hdr := f.quote(t, quoteBody("01310-100", 1), "10.0.0.1")
	if code != http.StatusTooManyRequests || hdr.Get("Retry-After") != "3000" {
		t.Fatalf("301ª: %d, Retry-After %q (quer 3000)", code, hdr.Get("Retry-After"))
	}
	*now = now.Add(50 * time.Minute)
	if code, _, _ := f.quote(t, quoteBody("01310-100", 1), "10.0.0.1"); code != http.StatusOK {
		t.Fatalf("hora seguinte: %d", code)
	}
}

// O IP vem do X-Buyer-IP só junto com o token da vitrine; sem o cabeçalho, conta o
// IP da conexão. Sem token nem chega ao limite (401).
func TestQuoteLimitIPSource(t *testing.T) {
	f, _, _, _ := quoteGuarded(t)
	for i := 0; i < quotesPerMinute; i++ {
		f.do(t, http.MethodPost, "/api/shipping/quote", quoteBody("01310-100", 1), storefrontHeaders())
	}
	if code, _, _ := f.quote(t, quoteBody("01310-100", 1), "10.0.0.9"); code != http.StatusOK {
		t.Fatalf("comprador com o próprio IP travado pelo IP da conexão: %d", code)
	}
	rec := f.do(t, http.MethodPost, "/api/shipping/quote", quoteBody("01310-100", 1), storefrontHeaders())
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("IP da conexão, 31ª: %d", rec.Code)
	}
	rec = f.do(t, http.MethodPost, "/api/shipping/quote", quoteBody("01310-100", 1), map[string]string{draftBuyerIP: "10.0.0.10"})
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("sem token: %d", rec.Code)
	}
}

var ipInLog = regexp.MustCompile(`\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}`)

// O log só tem a contagem da hora: sem CEP e sem IP.
func TestQuoteGuardLogOnlyCounts(t *testing.T) {
	f, _, now, logs := quoteGuarded(t)
	for i := 0; i < quotesPerMinute+2; i++ {
		f.quote(t, quoteBody("74180-015", 1), "203.0.113.7")
	}
	*now = now.Add(time.Hour)
	f.quote(t, quoteBody("74180-015", 1), "203.0.113.7")
	want := "[CHECKOUT] frete na última hora: 1 cotações novas, 29 do cache, 2 recusadas (429)"
	if len(*logs) != 1 || (*logs)[0] != want {
		t.Fatalf("log:\n%s\nquer:\n%s", strings.Join(*logs, "\n"), want)
	}
	for _, line := range *logs {
		if cepInLog.MatchString(line) || ipInLog.MatchString(line) {
			t.Fatalf("log com CEP ou IP: %q", line)
		}
	}
}
