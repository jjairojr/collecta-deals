package api

// G1115: ramos sensíveis do POST /api/orders que não tinham teste. Só testes, nenhum
// código de produção muda.

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"opdeals/internal/orders"
	"opdeals/internal/packs"
	"opdeals/internal/shipping"
	"opdeals/internal/trades"
)

// duringQuote roda during na cotação do frete, que fica entre a prévia do carrinho e a
// trava do CreateBeside: é a janela em que o estoque pode mudar de verdade.
type duringQuote struct {
	*fakeQuoter
	during func()
	calls  *int
}

func (q duringQuote) Quote(ctx context.Context, from, to string, products []shipping.Product) ([]shipping.Service, error) {
	*q.calls++
	q.during()
	return q.fakeQuoter.Quote(ctx, from, to, products)
}

// orders.go:818-821. O preço muda depois da prévia e antes da trava: a trava pega a
// diferença, responde 409 price_changed com o preço novo e não grava pedido nem abre
// página do Mercado Pago.
func TestOrderPriceChangedInsideLock(t *testing.T) {
	f := checkoutServer(t)
	calls := 0
	f.s.Checkout.Quoter = duringQuote{fakeQuoter: f.quoter, calls: &calls, during: func() {
		if _, err := f.store.SetListings(map[string]trades.Listing{
			f.newer.ID: {AskBRL: 300, Listed: true},
			f.older.ID: {AskBRL: 300, Listed: true},
		}); err != nil {
			t.Fatal(err)
		}
	}}
	rec := f.do(t, http.MethodPost, "/api/orders", validOrderBody(1, 25000), storefrontHeaders())
	if calls != 1 {
		t.Fatalf("a cotação rodou %d vez(es): a prévia não passou", calls)
	}
	if rec.Code != http.StatusConflict {
		t.Fatalf("status %d, corpo %s", rec.Code, rec.Body.String())
	}
	var body struct {
		Error string `json:"error"`
		Lines []struct {
			SKU       string `json:"sku"`
			UnitCents int64  `json:"unitCents"`
		} `json:"lines"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Error != "price_changed" || len(body.Lines) != 1 || body.Lines[0].SKU != teachSKU || body.Lines[0].UnitCents != 30000 {
		t.Fatalf("corpo %s", rec.Body.String())
	}
	if all, _ := f.s.Checkout.Orders.List(); len(all) != 0 {
		t.Fatalf("gravou pedido: %+v", all)
	}
	if len(f.gw.prefs) != 0 {
		t.Fatalf("abriu %d página(s) do MP", len(f.gw.prefs))
	}
}

// orders.go:805-808. O estoque fica ilegível depois da prévia: a trava não grava nada,
// a resposta é só erro_interno e o motivo vai ao log, sem dado do comprador (G480).
func TestOrderStockUnreadableInsideLock(t *testing.T) {
	f := checkoutServer(t)
	broken := filepath.Join(t.TempDir(), "packs.json")
	if err := os.WriteFile(broken, []byte("{"), 0o644); err != nil {
		t.Fatal(err)
	}
	calls := 0
	f.s.Checkout.Quoter = duringQuote{fakeQuoter: f.quoter, calls: &calls, during: func() {
		f.s.Packs = packs.NewStore(broken)
	}}
	var code int
	var resp string
	log := captureStdout(t, func() {
		rec := f.do(t, http.MethodPost, "/api/orders", validOrderBody(1, 25000), storefrontHeaders())
		code, resp = rec.Code, rec.Body.String()
		wantOrderError(t, rec, http.StatusInternalServerError, "erro_interno", "unexpected end")
	})
	if calls != 1 {
		t.Fatalf("a cotação rodou %d vez(es): a prévia não passou (%d %s)", calls, code, resp)
	}
	if !strings.Contains(log, "[CHECKOUT] criar pedido, gravar pedido: unexpected end of JSON input\n") {
		t.Fatalf("log = %q", log)
	}
	checkNoPrivate(t, log)
	if all, _ := f.s.Checkout.Orders.List(); len(all) != 0 {
		t.Fatalf("gravou pedido: %+v", all)
	}
	if len(f.gw.prefs) != 0 {
		t.Fatalf("abriu %d página(s) do MP", len(f.gw.prefs))
	}
}

// orders.go:879-883. A tentativa anterior segura o cupom que a nova pede, e a troca não
// vale. O pedido novo é cancelado antes de reservar o cupom e de abrir a página do MP;
// a anterior segue pendente, com o cupom, e nada é solto.
func TestCouponHeldByPreviousReplaceFails(t *testing.T) {
	cases := []struct {
		name   string
		kept   bool
		calls  int
		status int
		code   string
		note   string
	}{
		{"gravação falha duas vezes", false, 2, http.StatusInternalServerError, "erro_interno", "falha ao trocar as tentativas anteriores"},
		{"anterior ficou valendo", true, 1, http.StatusConflict, "previous_order_active", "o pedido #1, anterior, ficou valendo"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f, fc := couponServer(t)
			old := f.createCouponOrder(t, "c1")
			orig := replaceOrders
			t.Cleanup(func() { replaceOrders = orig })
			calls := 0
			replaceOrders = func(st *orders.Store, ids []string, _ func(orders.Order) bool, _ string, _ int) ([]orders.Order, []orders.Order, error) {
				calls++
				if c.kept {
					cur, err := st.Get(ids[0])
					if err != nil {
						t.Fatal(err)
					}
					return nil, []orders.Order{cur}, nil
				}
				return nil, nil, errors.New("disco cheio")
			}
			var rec int
			var body map[string]any
			log := captureStdout(t, func() {
				r := f.do(t, http.MethodPost, "/api/orders", couponBody(1, 25000, "c1"), storefrontHeaders())
				rec = r.Code
				if err := json.Unmarshal(r.Body.Bytes(), &body); err != nil {
					t.Fatal(err)
				}
			})
			if calls != c.calls || rec != c.status || body["error"] != c.code {
				t.Fatalf("troca %d vez(es), %d %v", calls, rec, body)
			}
			if c.kept && body["previousOrder"] != float64(old.Number) {
				t.Fatalf("previousOrder = %v", body["previousOrder"])
			}
			if len(fc.reserves) != 1 || len(fc.releasedCodes()) != 0 {
				t.Fatalf("reservas %d, soltos %v: o pedido novo mexeu no cupom", len(fc.reserves), fc.releasedCodes())
			}
			if len(f.gw.prefs) != 1 {
				t.Fatalf("%d páginas do MP, quer só a da anterior", len(f.gw.prefs))
			}
			prev := f.order(t, old.ID)
			if prev.Status != orders.StatusPending || len(prev.Coupons) != 1 || !prev.CouponsReleasedAt.IsZero() || prev.SupersededBy != 0 {
				t.Fatalf("anterior = %s, cupons %d, trocada por %d", prev.Status, len(prev.Coupons), prev.SupersededBy)
			}
			all, _ := f.s.Checkout.Orders.List()
			var fresh *orders.Order
			for i := range all {
				if all[i].ID != old.ID {
					fresh = &all[i]
				}
			}
			if len(all) != 2 || fresh == nil || fresh.Status != orders.StatusCancelled || fresh.Notes != c.note || len(fresh.Coupons) != 0 {
				t.Fatalf("pedidos = %+v", all)
			}
			checkNoPrivate(t, log)
		})
	}
}

// coupons.go:110-112. A gravação dos cupons no pedido falha e a soltura também: a falha
// da soltura vai ao log, o comprador recebe só erro_interno.
func TestCouponWriteErrorReleaseFailsIsLogged(t *testing.T) {
	f, fc := couponServer(t)
	fc.releaseErr = errors.New("collecta fora do ar")
	f.s.Checkout.Coupons = lockingCoupons{fakeCoupons: fc, lock: readOnlyOrders(t, f)}
	log := captureStdout(t, func() {
		rec := f.do(t, http.MethodPost, "/api/orders", couponBody(2, 25000, "c1"), storefrontHeaders())
		wantOrderError(t, rec, http.StatusInternalServerError, "erro_interno", "collecta fora do ar")
	})
	for _, want := range []string{
		"[CHECKOUT] release após falha de gravação pedido #1: collecta fora do ar\n",
		"[CHECKOUT] criar pedido, gravar cupons pedido #1: ",
	} {
		if strings.Count(log, want) != 1 {
			t.Fatalf("log sem %q:\n%s", want, log)
		}
	}
	if len(fc.reserves) != 1 || len(fc.releasedCodes()) != 0 {
		t.Fatalf("reservas %d, soltos %v", len(fc.reserves), fc.releasedCodes())
	}
	checkNoPrivate(t, log)
}
