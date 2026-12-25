package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"opdeals/internal/collecta"
	"opdeals/internal/orders"
)

// collectaStub é o collecta-app de mentira, atrás do cliente HTTP de verdade: o erro que
// chega ao reserveCoupons é o mesmo que o servidor no ar recebe.
func collectaStub(t *testing.T, reserve func(w http.ResponseWriter, r *http.Request, stop <-chan struct{})) (*collecta.HTTP, *atomic.Int32) {
	t.Helper()
	stop := make(chan struct{})
	releases := new(atomic.Int32)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/store/coupons/reserve":
			reserve(w, r, stop)
		case "/store/coupons/release":
			releases.Add(1)
			_, _ = w.Write([]byte(`{"ok":true}`))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(func() {
		close(stop)
		srv.Close()
	})
	return collecta.New(srv.URL, "token-de-teste"), releases
}

func TestCouponLostReplyAnswersCode(t *testing.T) {
	cases := []struct {
		name    string
		reserve func(http.ResponseWriter, *http.Request, <-chan struct{})
		logged  string
		minWait time.Duration
	}{
		// Os 8 s de verdade do collecta.New: o write guard tira o cancelamento da
		// requisição, então só o prazo do cliente encerra a espera. Nenhum prazo muda.
		{"sem resposta em 8 s", func(w http.ResponseWriter, r *http.Request, stop <-chan struct{}) {
			select {
			case <-r.Context().Done():
			case <-stop:
			}
		}, "collecta: tempo esgotado", 8 * time.Second},
		{"502", func(w http.ResponseWriter, r *http.Request, _ <-chan struct{}) {
			http.Error(w, "<html>bad gateway</html>", http.StatusBadGateway)
		}, "collecta: HTTP 502", 0},
		{"corpo ilegível", func(w http.ResponseWriter, r *http.Request, _ <-chan struct{}) {
			_, _ = w.Write([]byte("<html>ok</html>"))
		}, "resposta ilegível", 0},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f, _ := couponServer(t)
			client, releases := collectaStub(t, c.reserve)
			f.s.Checkout.Coupons = client
			var rec *httptest.ResponseRecorder
			start := time.Now()
			log := captureStdout(t, func() {
				rec = f.do(t, http.MethodPost, "/api/orders", couponBody(1, 25000, "c1"), storefrontHeaders())
			})
			if waited := time.Since(start); waited < c.minWait {
				t.Fatalf("respondeu em %v, antes do prazo do cliente", waited)
			}
			if rec.Code != http.StatusBadGateway {
				t.Fatalf("status %d body %s", rec.Code, rec.Body.String())
			}
			var got map[string]any
			if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
				t.Fatalf("corpo não é JSON: %q", rec.Body.String())
			}
			// Só o código: nada do texto do collecta-app nem do erro de rede chega ao site.
			if len(got) != 1 || got["error"] != "cupons_indisponiveis" {
				t.Fatalf("corpo = %v", got)
			}
			if !strings.Contains(log, c.logged) {
				t.Fatalf("log sem %q: %q", c.logged, log)
			}
			checkNoPrivate(t, log)
			all, _ := f.s.Checkout.Orders.List()
			if len(all) != 1 || all[0].Status != orders.StatusCancelled || len(all[0].Coupons) != 0 {
				t.Fatalf("pedidos = %+v", all)
			}
			if len(f.gw.prefs) != 0 {
				t.Fatal("nenhuma preferência do MP pode ser criada")
			}
			// G1114-A não solta nada: a soltura é a G1114-B.
			if n := releases.Load(); n != 0 {
				t.Fatalf("releases = %d", n)
			}
		})
	}
}

func TestCouponRefusalKeepsMessage(t *testing.T) {
	f, _ := couponServer(t)
	client, _ := collectaStub(t, func(w http.ResponseWriter, r *http.Request, _ <-chan struct{}) {
		w.WriteHeader(http.StatusConflict)
		_, _ = w.Write([]byte(`{"message":"Cupom já usado"}`))
	})
	f.s.Checkout.Coupons = client
	rec := f.do(t, http.MethodPost, "/api/orders", couponBody(1, 25000, "c1"), storefrontHeaders())
	if rec.Code != http.StatusConflict {
		t.Fatalf("status %d body %s", rec.Code, rec.Body.String())
	}
	var got map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	// A recusa segue como hoje: coupon_invalid com a mensagem do collecta-app.
	if got["error"] != "coupon_invalid" || got["message"] != "Cupom já usado" {
		t.Fatalf("corpo = %v", got)
	}
}
