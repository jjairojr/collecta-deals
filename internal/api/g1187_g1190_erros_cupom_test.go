package api

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"opdeals/internal/logx"
	"opdeals/internal/orders"
	"opdeals/internal/promos"
	"opdeals/internal/trades"
)

// G1187: quando o servidor não consegue conferir o código (POST /api/promos/check),
// responde 500 {"error":"erro_interno"} em JSON, sem o texto do sistema, e grava o
// erro no log do checkout. Antes saía texto puro, e o site quebrava no res.json().
func TestPromoCheckServerErrorsAreLoggedJSON(t *testing.T) {
	cases := []struct {
		name  string
		setup func(t *testing.T, f *checkoutFixture) string
		log   string
	}{
		{
			name: "pedidos ilegíveis",
			setup: func(t *testing.T, f *checkoutFixture) string {
				f.s.Checkout.Orders = orders.NewStore(corruptFile(t, "orders.json"), logx.New(io.Discard))
				return "BEMVINDO"
			},
			log: "[CHECKOUT] conferir código, pedidos: ",
		},
		{
			name: "novidades sem estoque legível",
			setup: func(t *testing.T, f *checkoutFixture) string {
				if _, err := f.s.Checkout.Promos.Add(promos.Promo{Code: "NOVIDADE5", Kind: promos.KindPercent, PercentBps: 500, NovidadesHoras: 48, Active: true}); err != nil {
					t.Fatal(err)
				}
				f.s.games["onepiece"].Trades = trades.NewStore(corruptFile(t, "trades.json"), logx.New(io.Discard))
				return "NOVIDADE5"
			},
			log: "[CHECKOUT] conferir código, novidades: ",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := checkoutServer(t)
			code := tc.setup(t, f)
			body := map[string]any{"code": code, "collectaUserId": "u1", "lines": []map[string]any{{"sku": teachSKU}}}
			var got *httptest.ResponseRecorder
			logs := captureStdout(t, func() {
				got = f.do(t, http.MethodPost, "/api/promos/check", body, storefrontHeaders())
			})
			wantOrderError(t, got, http.StatusInternalServerError, "erro_interno", "invalid character")
			if !strings.Contains(logs, tc.log) || !strings.Contains(logs, "invalid character") {
				t.Fatalf("log do checkout sem o erro: %q", logs)
			}
		})
	}
}

// G1190: as recusas do pedido que o site passa a traduzir (ORDER_ERRORS da #647)
// saem do Go com 400 e só {"error": <texto exato>}. "quantidade inválida para" leva o
// SKU no fim, por isso o site compara pelo começo. Nenhum pedido é gravado.
func TestOrderCreateCartAndCouponRejections(t *testing.T) {
	line := func(sku string, qty int) map[string]any {
		return map[string]any{"sku": sku, "qty": qty, "unitCents": 25000}
	}
	ids := func(n int) []string {
		out := make([]string, n)
		for i := range out {
			out[i] = fmt.Sprintf("cupom-%d", i+1)
		}
		return out
	}
	cases := []struct {
		name string
		edit func(b map[string]any)
		want string
	}{
		{"carrinho vazio", func(b map[string]any) { b["lines"] = []map[string]any{} }, "carrinho vazio"},
		{"sem linhas", func(b map[string]any) { delete(b, "lines") }, "carrinho vazio"},
		{"linha sem sku", func(b map[string]any) { b["lines"] = []map[string]any{line("", 1)} }, "item repetido ou sem sku"},
		{"linha repetida", func(b map[string]any) { b["lines"] = []map[string]any{line(teachSKU, 1), line(teachSKU, 1)} }, "item repetido ou sem sku"},
		{"quantidade 0", func(b map[string]any) { b["lines"] = []map[string]any{line(teachSKU, 0)} }, "quantidade inválida para " + teachSKU},
		{"quantidade negativa", func(b map[string]any) { b["lines"] = []map[string]any{line(teachSKU, -1)} }, "quantidade inválida para " + teachSKU},
		{"quantidade 100", func(b map[string]any) { b["lines"] = []map[string]any{line(teachSKU, maxLineQty+1)} }, "quantidade inválida para " + teachSKU},
		{"cupom vazio", func(b map[string]any) { b["collectaUserId"] = "u1"; b["couponIds"] = []string{"cupom-1", "  "} }, "cupom inválido"},
		{"21 cupons", func(b map[string]any) { b["collectaUserId"] = "u1"; b["couponIds"] = ids(maxCoupons + 1) }, "cupons demais"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := checkoutServer(t)
			b := validOrderBody(1, 25000)
			tc.edit(b)
			rec := f.do(t, http.MethodPost, "/api/orders", b, storefrontHeaders())
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("status %d, quer 400, corpo %s", rec.Code, rec.Body.String())
			}
			var body map[string]any
			if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
				t.Fatalf("corpo não é JSON: %v, %s", err, rec.Body.String())
			}
			if len(body) != 1 || body["error"] != tc.want {
				t.Fatalf("corpo %v, quer só error=%q", body, tc.want)
			}
			if all, _ := f.s.Checkout.Orders.List(); len(all) != 0 {
				t.Fatalf("recusa gravou pedido: %+v", all)
			}
		})
	}
}

// Os limites que as recusas acima usam são os mesmos da tela: 99 por item
// (storefront/lib/cart-add.ts) e 20 cupons (a trava da #647). Mudar um aqui sem o
// outro faz o site deixar o que o servidor recusa.
func TestCartAndCouponLimitsStay(t *testing.T) {
	if maxLineQty != 99 || maxCoupons != 20 {
		t.Fatalf("maxLineQty=%d maxCoupons=%d, quer 99 e 20", maxLineQty, maxCoupons)
	}
	twenty := make([]string, maxCoupons)
	for i := range twenty {
		twenty[i] = fmt.Sprintf("c%d", i)
	}
	if got, err := normalizeCouponIDs(twenty); err != nil || len(got) != maxCoupons {
		t.Fatalf("20 cupons: %v, %v", got, err)
	}
	// O repetido conta uma vez: 21 entradas com 1 repetida ainda são 20 cupons.
	if got, err := normalizeCouponIDs(append(twenty, "c0")); err != nil || len(got) != maxCoupons {
		t.Fatalf("20 cupons + 1 repetido: %v, %v", got, err)
	}
	if _, err := normalizeCouponIDs(append(twenty, "c20")); err == nil || err.Error() != "cupons demais" {
		t.Fatalf("21 cupons: %v", err)
	}
}
