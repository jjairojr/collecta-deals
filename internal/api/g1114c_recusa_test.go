package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"opdeals/internal/collecta"
	"opdeals/internal/orders"
)

// G1114-C: na resposta perdida, a recusa do Collecta na soltura marca CouponsReleasedAt
// com uma nota, e a varredura para. 5xx, prazo e os 4xx que não são recusa do código
// seguem repetindo.

// refusingApp é o collecta-app de mentira atrás do cliente HTTP de verdade. A reserva
// volta com valor (reserveOK) ou cai num 502. A soltura responde releaseStatus, ou
// fica sem resposta (block). Cada tentativa de soltura fica guardada.
type refusingApp struct {
	mu            sync.Mutex
	reserveOK     bool
	releaseStatus int
	block         bool
	attempts      [][]string
}

func (a *refusingApp) set(fn func(a *refusingApp)) {
	a.mu.Lock()
	defer a.mu.Unlock()
	fn(a)
}

func (a *refusingApp) tries() [][]string {
	a.mu.Lock()
	defer a.mu.Unlock()
	return slices.Clone(a.attempts)
}

func newRefusingApp(t *testing.T) (*collecta.HTTP, *refusingApp) {
	t.Helper()
	app := &refusingApp{releaseStatus: http.StatusOK}
	stop := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/store/coupons/reserve":
			var in struct {
				CouponIDs []string `json:"couponIds"`
			}
			_ = json.NewDecoder(r.Body).Decode(&in)
			app.mu.Lock()
			ok := app.reserveOK
			app.mu.Unlock()
			if !ok {
				http.Error(w, "<html>bad gateway</html>", http.StatusBadGateway)
				return
			}
			out := make([]collecta.Coupon, 0, len(in.CouponIDs))
			for _, id := range in.CouponIDs {
				out = append(out, collecta.Coupon{ID: id, Code: "REAL-" + strings.ToUpper(id), ValueCents: 1000})
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"coupons": out})
		case "/store/coupons/release":
			var in struct {
				Codes []string `json:"codes"`
			}
			_ = json.NewDecoder(r.Body).Decode(&in)
			app.mu.Lock()
			app.attempts = append(app.attempts, in.Codes)
			status, block := app.releaseStatus, app.block
			app.mu.Unlock()
			if block {
				select {
				case <-r.Context().Done():
				case <-stop:
				}
				return
			}
			if status == http.StatusOK {
				_, _ = w.Write([]byte(`{"ok":true}`))
				return
			}
			w.WriteHeader(status)
			_, _ = w.Write([]byte(`{"message":"COD-C1 não está reservado para ana@example.com"}`))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(func() {
		close(stop)
		srv.Close()
	})
	return collecta.New(srv.URL, "token-de-teste"), app
}

// lostOrder cria o pedido de resposta perdida (reserva em 502) com os códigos de c1 e c2.
func lostOrder(t *testing.T, f *checkoutFixture) orders.Order {
	t.Helper()
	rec := f.do(t, http.MethodPost, "/api/orders", lostBody(), storefrontHeaders())
	f.s.background.Wait()
	if rec.Code != http.StatusBadGateway {
		t.Fatalf("status %d body %s", rec.Code, rec.Body.String())
	}
	var out orders.Order
	all, err := f.s.Checkout.Orders.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, o := range all {
		if lostReply(o) {
			out = o
		}
	}
	if out.ID == "" {
		t.Fatalf("nenhum pedido de resposta perdida em %+v", all)
	}
	return out
}

func getOrder(t *testing.T, f *checkoutFixture, id string) orders.Order {
	t.Helper()
	o, err := f.s.Checkout.Orders.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	return o
}

func TestLostReplyRefusedReleaseMarksAndStops(t *testing.T) {
	for _, status := range []int{http.StatusBadRequest, http.StatusNotFound, http.StatusConflict, http.StatusUnprocessableEntity} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			f, _ := couponServer(t)
			client, app := newRefusingApp(t)
			app.releaseStatus = status
			f.s.Checkout.Coupons = client
			var o orders.Order
			log := captureStdout(t, func() {
				o = lostOrder(t, f)
				f.s.sweepCoupons(t.Context())
				f.s.sweepCoupons(t.Context())
			})
			if got := app.tries(); len(got) != 1 {
				t.Fatalf("tentativas de soltura = %v, quero 1", got)
			}
			if o.Status != orders.StatusCancelled || o.CouponsReleasedAt.IsZero() {
				t.Fatalf("pedido = status %s, solto em %v", o.Status, o.CouponsReleasedAt)
			}
			if !strings.Contains(o.Notes, "soltura recusada pelo Collecta") {
				t.Fatalf("nota sem a recusa: %q", o.Notes)
			}
			if len(o.Coupons) != 2 {
				t.Fatalf("os códigos saíram do pedido: %+v", o.Coupons)
			}
			if strings.Contains(log, "fica para a varredura") {
				t.Fatalf("a recusa foi logada como falha que repete:\n%s", log)
			}
			if n := strings.Count(log, "soltura recusada"); n != 1 {
				t.Fatalf("%d linhas da recusa, quero 1:\n%s", n, log)
			}
			for _, private := range []string{"COD-C1", "COD-C2", "COD-ALHEIO", "não está reservado"} {
				if strings.Contains(log, private) || strings.Contains(o.Notes, private) {
					t.Fatalf("log ou nota mostra %q:\nlog: %s\nnota: %s", private, log, o.Notes)
				}
			}
			checkNoPrivate(t, log)
			checkNoPrivate(t, o.Notes)
		})
	}
}

// Prazo, 5xx e os 4xx que não falam do código (credencial, limite) não marcam: a
// varredura repete a cada rodada.
func TestLostReplyOtherReleaseErrorsKeepRetrying(t *testing.T) {
	cases := []struct {
		name   string
		status int
		block  bool
	}{
		{"500", http.StatusInternalServerError, false},
		{"502", http.StatusBadGateway, false},
		{"503", http.StatusServiceUnavailable, false},
		{"401", http.StatusUnauthorized, false},
		{"403", http.StatusForbidden, false},
		{"429", http.StatusTooManyRequests, false},
		{"prazo", http.StatusOK, true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f, _ := couponServer(t)
			client, app := newRefusingApp(t)
			// A primeira soltura falha com 502 em qualquer caso; o caso entra depois,
			// direto na releaseCoupons, com prazo curto quando ela fica sem resposta.
			app.releaseStatus = http.StatusBadGateway
			f.s.Checkout.Coupons = client
			o := lostOrder(t, f)
			app.set(func(a *refusingApp) {
				a.releaseStatus = c.status
				a.block = c.block
			})
			for range 2 {
				ctx, cancel := context.WithTimeout(t.Context(), 200*time.Millisecond)
				err := f.s.releaseCoupons(ctx, o)
				cancel()
				if err == nil || errors.Is(err, errReleaseRefused) {
					t.Fatalf("releaseCoupons = %v, quero erro que repete", err)
				}
			}
			if got := app.tries(); len(got) != 3 {
				t.Fatalf("tentativas = %d, quero 3", len(got))
			}
			again := getOrder(t, f, o.ID)
			if !again.CouponsReleasedAt.IsZero() || strings.Contains(again.Notes, "soltura recusada") {
				t.Fatalf("marcou sem recusa: %+v", again)
			}
			if !couponsReleasable(again, time.Now()) {
				t.Fatal("o pedido saiu da varredura")
			}
		})
	}
}

// A recusa na soltura de um pedido de resposta perdida não mexe em mais nada: o pedido
// pago com cupom fica como está, e o cancelado com cupom de verdade (com valor) segue
// repetindo, porque a recusa dele não quer dizer que não houve reserva.
func TestRefusedReleaseLeavesOtherOrdersAlone(t *testing.T) {
	f, _ := couponServer(t)
	client, app := newRefusingApp(t)
	f.s.Checkout.Coupons = client
	app.reserveOK = true

	paid := f.createCouponOrder(t, "c5")
	if _, err := f.s.Checkout.Orders.Update(paid.ID, func(o *orders.Order) { o.Status = orders.StatusPaid }); err != nil {
		t.Fatal(err)
	}
	real := f.createCouponOrder(t, "c6")
	if _, err := f.s.Checkout.Orders.Update(real.ID, func(o *orders.Order) { o.Status = orders.StatusPaid }); err != nil {
		t.Fatal(err)
	}
	// Pago primeiro para o pedido novo não cancelar este como tentativa anterior.
	if _, err := f.s.Checkout.Orders.Update(real.ID, func(o *orders.Order) { o.Status = orders.StatusCancelled }); err != nil {
		t.Fatal(err)
	}
	paidBefore := getOrder(t, f, paid.ID)
	realBefore := getOrder(t, f, real.ID)

	app.set(func(a *refusingApp) {
		a.reserveOK = false
		a.releaseStatus = http.StatusNotFound
	})
	lost := lostOrder(t, f)
	if lost.CouponsReleasedAt.IsZero() {
		t.Fatal("o pedido de resposta perdida não foi marcado")
	}
	f.s.sweepCoupons(t.Context())
	f.s.sweepCoupons(t.Context())

	if got := getOrder(t, f, paid.ID); got.Status != orders.StatusPaid || !got.CouponsReleasedAt.IsZero() || got.Notes != paidBefore.Notes || len(got.Coupons) != 1 {
		t.Fatalf("o pedido pago mudou: %+v", got)
	}
	got := getOrder(t, f, real.ID)
	if !got.CouponsReleasedAt.IsZero() || got.Notes != realBefore.Notes || got.Coupons[0].ValueBRL == 0 {
		t.Fatalf("o cancelado com cupom de verdade mudou: %+v", got)
	}
	// 1 tentativa do pedido perdido; 2 do cancelado de verdade, uma por rodada.
	var lostTries, realTries int
	for _, codes := range app.tries() {
		switch {
		case slices.Contains(codes, "REAL-C6"):
			realTries++
		case slices.Contains(codes, "COD-C1"):
			lostTries++
		default:
			t.Fatalf("soltura de códigos alheios: %v", codes)
		}
	}
	if lostTries != 1 || realTries != 2 {
		t.Fatalf("tentativas: perdido %d (quero 1), cancelado de verdade %d (quero 2)", lostTries, realTries)
	}
}

func TestLostReplyNeedsZeroValues(t *testing.T) {
	base := orders.Order{Status: orders.StatusCancelled, Coupons: []orders.Coupon{{ID: "c1", Code: "A"}}}
	if !lostReply(base) {
		t.Fatal("cancelado com cupom de valor 0 é resposta perdida")
	}
	withValue := base
	withValue.Coupons = []orders.Coupon{{ID: "c1", Code: "A"}, {ID: "c2", Code: "B", ValueBRL: 10}}
	withDiscount := base
	withDiscount.Totals.DiscountBRL = 10
	pending := base
	pending.Status = orders.StatusPending
	empty := base
	empty.Coupons = nil
	for name, o := range map[string]orders.Order{"com valor": withValue, "com desconto": withDiscount, "pendente": pending, "sem cupom": empty} {
		if lostReply(o) {
			t.Fatalf("%s não é resposta perdida", name)
		}
	}
}
