package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

const (
	codeA = "3f0c7a52-1111-4000-8000-000000000001"
	codeB = "3f0c7a52-1111-4000-8000-000000000002"
)

// creditArena credita todo envio que chega, como a Arena que não conhece requestId.
type creditArena struct {
	mu      sync.Mutex
	balance int
	got     int
	lose    error         // grava e perde a resposta
	before  func()        // roda antes de gravar
	hold    chan struct{} // segura a resposta
	ctx     context.Context
}

func (a *creditArena) Arena(ctx context.Context, _, _, _ string, body []byte) (int, []byte, error) {
	a.mu.Lock()
	a.got++
	a.ctx = ctx
	before, hold, lose := a.before, a.hold, a.lose
	a.mu.Unlock()
	if before != nil {
		before()
	}
	if hold != nil {
		<-hold
	}
	var in struct{ Amount int }
	if err := json.Unmarshal(body, &in); err != nil {
		return 0, nil, err
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.balance+in.Amount < 0 {
		return http.StatusBadRequest, []byte(`{"message":"O jogador não tem esse saldo para debitar"}`), nil
	}
	a.balance += in.Amount
	if lose != nil {
		return 0, nil, lose
	}
	return http.StatusOK, []byte(fmt.Sprintf(`{"id":"e%d","amount":%d}`, a.got, in.Amount)), nil
}

func (a *creditArena) set(f func()) {
	a.mu.Lock()
	defer a.mu.Unlock()
	f()
}

type creditLab struct {
	t     *testing.T
	arena *creditArena
	s     *Server
	h     http.Handler
	now   time.Time
}

func newCreditLab(t *testing.T) *creditLab {
	t.Helper()
	s, _ := storefrontServer(t)
	l := &creditLab{t: t, arena: &creditArena{}, s: s, now: time.Date(2026, 12, 11, 9, 0, 0, 0, time.UTC)}
	s.adminToken, s.Arena = "secret", l.arena
	s.credits.now = func() time.Time { return l.now }
	l.h = s.Handler()
	return l
}

func creditBody(code string, amount int) string {
	return fmt.Sprintf(`{"kind":"ADJUST","userId":"u1","amount":%d,"reason":"exemplo","requestId":%q}`, amount, code)
}

func (l *creditLab) request(ctx context.Context, body string, attempt int) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPost, "/api/arena/credit", strings.NewReader(body)).WithContext(ctx)
	req.Header.Set("X-Admin-Token", "secret")
	if attempt > 0 {
		req.Header.Set(creditAttemptHeader, strconv.Itoa(attempt))
	}
	rec := httptest.NewRecorder()
	l.h.ServeHTTP(rec, req)
	return rec
}

func (l *creditLab) send(code string, amount, attempt int) *httptest.ResponseRecorder {
	return l.request(context.Background(), creditBody(code, amount), attempt)
}

func (l *creditLab) want(rec *httptest.ResponseRecorder, status, got, balance int) {
	l.t.Helper()
	if rec.Code != status || l.arena.got != got || l.arena.balance != balance {
		l.t.Fatalf("status %d (%s), %d envios, saldo %d; quero %d, %d, %d", rec.Code, rec.Body, l.arena.got, l.arena.balance, status, got, balance)
	}
}

func TestCreditThreeSendsAtOnceCreditOnce(t *testing.T) {
	l := newCreditLab(t)
	l.arena.hold = make(chan struct{})
	replies := make(chan *httptest.ResponseRecorder, 3)
	for range 3 {
		go func() { replies <- l.send(codeA, 100, 1) }()
	}
	time.Sleep(50 * time.Millisecond)
	close(l.arena.hold)
	for range 3 {
		if rec := <-replies; rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"id":"e1"`) {
			t.Errorf("status %d %s", rec.Code, rec.Body)
		}
	}
	if l.arena.got != 1 || l.arena.balance != 100 {
		t.Fatalf("%d envios, saldo %d", l.arena.got, l.arena.balance)
	}
}

func TestCreditRepeatAfterSuccess(t *testing.T) {
	l := newCreditLab(t)
	first := l.send(codeA, 100, 1)
	l.now = l.now.Add(creditKeep - time.Second)
	for _, attempt := range []int{0, 1, 2, 9} {
		rec := l.send(codeA, 100, attempt)
		l.want(rec, http.StatusOK, 1, 100)
		if rec.Body.String() != first.Body.String() {
			t.Errorf("tentativa %d: %s", attempt, rec.Body)
		}
	}
	l.want(l.send(codeB, 100, 1), http.StatusOK, 2, 200)
}

func TestCreditUncertainNeverRepeatsAlone(t *testing.T) {
	l := newCreditLab(t)
	l.arena.lose = errors.New("timeout")
	l.want(l.send(codeA, 100, 1), http.StatusBadGateway, 1, 100)
	l.arena.lose = nil
	l.want(l.send(codeA, 100, 2), http.StatusBadGateway, 1, 100)
	l.now = l.now.Add(3 * time.Hour)
	l.want(l.send(codeA, 100, 1), http.StatusBadGateway, 1, 100)
	l.want(l.send(codeA, 100, 0), http.StatusBadGateway, 1, 100)
}

func TestCreditNextAttemptPassesAfterWait(t *testing.T) {
	l := newCreditLab(t)
	l.arena.lose = errors.New("timeout")
	l.arena.before = func() { l.now = l.now.Add(5 * time.Second) }
	l.send(codeA, 100, 1)
	l.arena.lose, l.arena.before, l.arena.balance = nil, nil, 0
	l.now = l.now.Add(creditRetryAfter - time.Second)
	l.want(l.send(codeA, 100, 2), http.StatusBadGateway, 1, 0)
	l.now = l.now.Add(time.Second)
	l.want(l.send(codeA, 100, 2), http.StatusOK, 2, 100)
	l.now = l.now.Add(time.Hour)
	l.want(l.send(codeA, 100, 1), http.StatusOK, 2, 100)
}

func TestCreditLateFirstAttemptWaitsForTheSecond(t *testing.T) {
	l := newCreditLab(t)
	l.arena.hold = make(chan struct{})
	second, first := make(chan *httptest.ResponseRecorder, 1), make(chan *httptest.ResponseRecorder, 1)
	go func() { second <- l.send(codeA, 100, 2) }()
	time.Sleep(30 * time.Millisecond)
	go func() { first <- l.send(codeA, 100, 1) }()
	time.Sleep(30 * time.Millisecond)
	close(l.arena.hold)
	a, b := <-second, <-first
	l.want(a, http.StatusOK, 1, 100)
	if b.Body.String() != a.Body.String() {
		t.Fatalf("a atrasada recebeu %s", b.Body)
	}
}

func TestCreditOtherContentSameCode(t *testing.T) {
	l := newCreditLab(t)
	l.send(codeA, 100, 1)
	for _, body := range []string{
		creditBody(codeA, 200),
		strings.Replace(creditBody(codeA, 100), "u1", "u2", 1),
		strings.Replace(creditBody(codeA, 100), "exemplo", "outro", 1),
		strings.Replace(creditBody(codeA, 100), "ADJUST", "PURCHASE", 1),
	} {
		rec := l.request(context.Background(), body, 2)
		l.want(rec, http.StatusConflict, 1, 100)
		if !strings.Contains(rec.Body.String(), creditCodeReused) {
			t.Error(rec.Body)
		}
	}
}

func TestCreditRefusalLetsTheNextAttemptPass(t *testing.T) {
	l := newCreditLab(t)
	l.want(l.send(codeA, -100, 1), http.StatusBadRequest, 1, 0)
	l.arena.balance = 100
	l.want(l.send(codeA, -100, 1), http.StatusBadRequest, 1, 100)
	l.want(l.send(codeA, -100, 2), http.StatusOK, 2, 0)
}

// O débito entra, a conexão cai e o navegador reenvia. Sem a trava, a Arena recusaria o
// segundo por falta de saldo e a tela diria que não debitou.
func TestCreditDebitThatEnteredIsNotReadAsRefused(t *testing.T) {
	l := newCreditLab(t)
	l.arena.balance = 100
	ctx, drop := context.WithCancel(context.Background())
	l.arena.before = drop
	l.request(ctx, creditBody(codeA, -100), 1)
	l.arena.before = nil
	l.want(l.send(codeA, -100, 1), http.StatusOK, 1, 0)
}

func TestCreditSurvivesTheBrowserLeavingButHasDeadline(t *testing.T) {
	l := newCreditLab(t)
	ctx, drop := context.WithCancel(context.Background())
	var after error
	l.arena.before = func() { drop(); after = l.arena.ctx.Err() }
	l.want(l.request(ctx, creditBody(codeA, 100), 1), http.StatusOK, 1, 100)
	if after != nil {
		t.Errorf("a saída do navegador cancelou o envio: %v", after)
	}
	if limit, ok := l.arena.ctx.Deadline(); !ok || time.Until(limit) > creditTimeout {
		t.Errorf("sem tempo limite: %v %v", limit, ok)
	}
}

func TestCreditUnreadableAndServerErrorsAreUncertain(t *testing.T) {
	for _, f := range []*fakeArena{
		{status: http.StatusOK, reply: "<html>"}, {status: http.StatusOK}, {status: 500, reply: "{}"}, {status: 503}, {status: 504},
	} {
		h := arenaServer(t, f)
		for range 3 {
			arenaRequest(h, http.MethodPost, "/api/arena/credit", creditBody(codeA, 100), "secret")
		}
		if len(f.calls) != 1 {
			t.Errorf("%d %q: %d envios", f.status, f.reply, len(f.calls))
		}
	}
}

func TestCreditCodeFormatAndAbsence(t *testing.T) {
	l := newCreditLab(t)
	for _, code := range []string{"", "1", strings.Repeat("a", 5000), codeA + "0"} {
		l.want(l.send(code, 100, 1), http.StatusBadRequest, 0, 0)
	}
	plain := `{"kind":"ADJUST","userId":"u1","amount":100,"reason":"exemplo"}`
	l.want(l.request(context.Background(), plain, 0), http.StatusOK, 1, 100)
	l.want(l.request(context.Background(), plain, 0), http.StatusOK, 2, 200)
}

func TestCreditMemoryHasLimitAndCleansUp(t *testing.T) {
	l := newCreditLab(t)
	code := func(i int) string { return fmt.Sprintf("aaaaaaaa-1111-4000-8000-%012d", i) }
	for i := range creditLimit {
		l.send(code(i), 1, 1)
	}
	l.want(l.send(codeA, 1, 1), http.StatusTooManyRequests, creditLimit, creditLimit)
	l.want(l.send(code(0), 1, 1), http.StatusOK, creditLimit, creditLimit)
	l.now = l.now.Add(creditKeep)
	l.want(l.send(codeA, 1, 1), http.StatusOK, creditLimit+1, creditLimit+1)
	if n := len(l.s.credits.entries); n != 1 {
		t.Errorf("sobraram %d", n)
	}
}
