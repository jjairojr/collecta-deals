package api

import (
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

// G1114-B: quando a resposta da reserva se perde, o pedido cancelado guarda os códigos
// que a rota do site achou na lista da própria pessoa e solta pela releaseCoupons.

// lostReplyStub é o collecta-app de mentira atrás do cliente HTTP de verdade. Guarda
// cada lista de códigos que chega à soltura.
type lostReplyStub struct {
	mu       sync.Mutex
	released [][]string
	failing  bool
}

func (st *lostReplyStub) codes() [][]string {
	st.mu.Lock()
	defer st.mu.Unlock()
	return slices.Clone(st.released)
}

func newLostReplyStub(t *testing.T, reserve func(w http.ResponseWriter, r *http.Request, stop <-chan struct{})) (*collecta.HTTP, *lostReplyStub) {
	t.Helper()
	stop := make(chan struct{})
	st := &lostReplyStub{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/store/coupons/reserve":
			reserve(w, r, stop)
		case "/store/coupons/release":
			var in struct {
				Codes []string `json:"codes"`
			}
			_ = json.NewDecoder(r.Body).Decode(&in)
			st.mu.Lock()
			failing := st.failing
			if !failing {
				st.released = append(st.released, in.Codes)
			}
			st.mu.Unlock()
			if failing {
				http.Error(w, "fora", http.StatusBadGateway)
				return
			}
			_, _ = w.Write([]byte(`{"ok":true}`))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(func() {
		close(stop)
		srv.Close()
	})
	return collecta.New(srv.URL, "token-de-teste"), st
}

// lostBody pede c1 e c2. O mapa traz também um código de um id que o pedido não pede,
// como se viesse forjado: ele não pode ser solto.
func lostBody() map[string]interface{} {
	b := couponBody(1, 25000, "c1", "c2")
	b["couponCodes"] = map[string]string{"c1": "COD-C1", "c2": "COD-C2", "c9": "COD-ALHEIO"}
	return b
}

func onlyOrder(t *testing.T, f *checkoutFixture) orders.Order {
	t.Helper()
	all, err := f.s.Checkout.Orders.List()
	if err != nil || len(all) != 1 {
		t.Fatalf("pedidos = %+v, %v", all, err)
	}
	return all[0]
}

func TestLostReplyReleasesOwnCodes(t *testing.T) {
	cases := []struct {
		name    string
		reserve func(http.ResponseWriter, *http.Request, <-chan struct{})
		minWait time.Duration
	}{
		// Os 8 s de verdade do collecta.New, como na G1114-A. Nenhum prazo muda.
		{"sem resposta em 8 s", func(w http.ResponseWriter, r *http.Request, stop <-chan struct{}) {
			select {
			case <-r.Context().Done():
			case <-stop:
			}
		}, 8 * time.Second},
		{"502", func(w http.ResponseWriter, r *http.Request, _ <-chan struct{}) {
			http.Error(w, "<html>bad gateway</html>", http.StatusBadGateway)
		}, 0},
		{"corpo ilegível", func(w http.ResponseWriter, r *http.Request, _ <-chan struct{}) {
			_, _ = w.Write([]byte("<html>ok</html>"))
		}, 0},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f, _ := couponServer(t)
			client, st := newLostReplyStub(t, c.reserve)
			f.s.Checkout.Coupons = client
			var rec *httptest.ResponseRecorder
			start := time.Now()
			log := captureStdout(t, func() {
				rec = f.do(t, http.MethodPost, "/api/orders", lostBody(), storefrontHeaders())
				f.s.background.Wait()
			})
			if waited := time.Since(start); waited < c.minWait {
				t.Fatalf("respondeu em %v, antes do prazo do cliente", waited)
			}
			// A resposta ao site não muda nesta parte.
			if rec.Code != http.StatusBadGateway {
				t.Fatalf("status %d body %s", rec.Code, rec.Body.String())
			}
			got := st.codes()
			if len(got) != 1 {
				t.Fatalf("solturas = %v, quero 1", got)
			}
			want := []string{"COD-C1", "COD-C2"}
			if have := slices.Sorted(slices.Values(got[0])); !slices.Equal(have, want) {
				t.Fatalf("soltou %v, quero %v", have, want)
			}
			o := onlyOrder(t, f)
			if o.Status != orders.StatusCancelled || o.CouponsReleasedAt.IsZero() {
				t.Fatalf("pedido = status %s, solto em %v", o.Status, o.CouponsReleasedAt)
			}
			// O desconto nunca foi aplicado: valor 0 e total sem desconto.
			for _, cp := range o.Coupons {
				if cp.ValueBRL != 0 {
					t.Fatalf("cupom gravado com valor: %+v", cp)
				}
			}
			if o.Totals.DiscountBRL != 0 {
				t.Fatalf("desconto gravado: %v", o.Totals.DiscountBRL)
			}
			if len(f.gw.prefs) != 0 {
				t.Fatal("nenhuma preferência do MP pode ser criada")
			}
			if n := strings.Count(log, "cupons da resposta perdida"); n != 1 {
				t.Fatalf("%d linhas da soltura, quero 1:\n%s", n, log)
			}
			if !strings.Contains(log, "soltura ok, 2 no pedido") {
				t.Fatalf("log sem a linha da soltura:\n%s", log)
			}
			for _, code := range []string{"COD-C1", "COD-C2", "COD-ALHEIO"} {
				if strings.Contains(log, code) {
					t.Fatalf("o log mostra o código %s:\n%s", code, log)
				}
			}
			checkNoPrivate(t, log)
		})
	}
}

func TestLostReplyKeepsCouponOfOtherLiveOrder(t *testing.T) {
	f, fc := couponServer(t)
	// O pedido pago da mesma pessoa segura o c1 (código IND-C1).
	paid := f.createCouponOrder(t, "c1")
	if _, err := f.s.Checkout.Orders.Update(paid.ID, func(o *orders.Order) { o.Status = orders.StatusPaid }); err != nil {
		t.Fatal(err)
	}
	fc.reserveErr = errors.New("collecta: HTTP 502")
	b := couponBody(1, 25000, "c1", "c2")
	b["couponCodes"] = map[string]string{"c1": "IND-C1", "c2": "IND-C2"}
	rec := f.do(t, http.MethodPost, "/api/orders", b, storefrontHeaders())
	f.s.background.Wait()
	if rec.Code != http.StatusBadGateway {
		t.Fatalf("status %d body %s", rec.Code, rec.Body.String())
	}
	if got := fc.releasedCodes(); !slices.Equal(got, []string{"IND-C2"}) {
		t.Fatalf("soltou %v, quero só IND-C2", got)
	}
	again, err := f.s.Checkout.Orders.Get(paid.ID)
	if err != nil {
		t.Fatal(err)
	}
	if again.Status != orders.StatusPaid || !again.CouponsReleasedAt.IsZero() || len(again.Coupons) != 1 {
		t.Fatalf("o pedido pago mudou: %+v", again)
	}
}

func TestRefusalWithCodesReleasesNothing(t *testing.T) {
	f, _ := couponServer(t)
	client, st := newLostReplyStub(t, func(w http.ResponseWriter, r *http.Request, _ <-chan struct{}) {
		w.WriteHeader(http.StatusConflict)
		_, _ = w.Write([]byte(`{"message":"Cupom já usado"}`))
	})
	f.s.Checkout.Coupons = client
	rec := f.do(t, http.MethodPost, "/api/orders", lostBody(), storefrontHeaders())
	f.s.background.Wait()
	if rec.Code != http.StatusConflict {
		t.Fatalf("status %d body %s", rec.Code, rec.Body.String())
	}
	if got := st.codes(); len(got) != 0 {
		t.Fatalf("a recusa soltou %v", got)
	}
	if o := onlyOrder(t, f); len(o.Coupons) != 0 {
		t.Fatalf("a recusa gravou cupons: %+v", o.Coupons)
	}
}

// A busca da rota falhou: o pedido chega sem códigos e tudo fica como hoje.
func TestLostReplyWithoutCodesChangesNothing(t *testing.T) {
	f, fc := couponServer(t)
	fc.reserveErr = errors.New("collecta: tempo esgotado")
	rec := f.do(t, http.MethodPost, "/api/orders", couponBody(1, 25000, "c1"), storefrontHeaders())
	f.s.background.Wait()
	if rec.Code != http.StatusBadGateway {
		t.Fatalf("status %d body %s", rec.Code, rec.Body.String())
	}
	if got := fc.releasedCodes(); len(got) != 0 {
		t.Fatalf("soltou %v sem códigos", got)
	}
	if o := onlyOrder(t, f); len(o.Coupons) != 0 || o.Status != orders.StatusCancelled {
		t.Fatalf("pedido = %+v", o)
	}
}

// A soltura falhou: o pedido fica com os códigos e sem CouponsReleasedAt, e a varredura
// solta uma vez só. Repetir não solta de novo.
func TestLostReplyFailedReleaseGoesToSweep(t *testing.T) {
	f, _ := couponServer(t)
	client, st := newLostReplyStub(t, func(w http.ResponseWriter, r *http.Request, _ <-chan struct{}) {
		http.Error(w, "fora", http.StatusBadGateway)
	})
	st.failing = true
	f.s.Checkout.Coupons = client
	log := captureStdout(t, func() {
		f.do(t, http.MethodPost, "/api/orders", lostBody(), storefrontHeaders())
		f.s.background.Wait()
	})
	if !strings.Contains(log, "soltura falhou, fica para a varredura") {
		t.Fatalf("log sem a falha:\n%s", log)
	}
	o := onlyOrder(t, f)
	if len(o.Coupons) != 2 || !o.CouponsReleasedAt.IsZero() {
		t.Fatalf("pedido depois da falha = %+v", o)
	}
	st.mu.Lock()
	st.failing = false
	st.mu.Unlock()
	f.s.sweepCoupons(t.Context())
	f.s.sweepCoupons(t.Context())
	if err := f.s.releaseCoupons(t.Context(), o); err != nil {
		t.Fatal(err)
	}
	if got := st.codes(); len(got) != 1 {
		t.Fatalf("solturas = %v, quero 1", got)
	}
	if o := onlyOrder(t, f); o.CouponsReleasedAt.IsZero() {
		t.Fatal("a varredura não marcou a soltura")
	}
}

func TestLostCouponsMatchRequestedIDs(t *testing.T) {
	long := strings.Repeat("X", maxCouponCode+1)
	got := lostCoupons([]string{"c1", "c2", "c3", "c4"}, map[string]string{
		"c1": " COD-C1 ", // espaço sai
		"c2": "",         // vazio não entra
		"c3": long,       // longo demais não entra
		"c9": "COD-ALHEIO",
	})
	if len(got) != 1 || got[0].ID != "c1" || got[0].Code != "COD-C1" || got[0].ValueBRL != 0 {
		t.Fatalf("lostCoupons = %+v", got)
	}
	if got := lostCoupons([]string{"c1"}, nil); len(got) != 0 {
		t.Fatalf("sem mapa = %+v", got)
	}
}
