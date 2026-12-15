package api

import (
	"net/http"
	"strings"
	"testing"

	"opdeals/internal/orders"
	"opdeals/internal/trades"
)

// O Kit 6 do site (#249) põe 6 boosters avulsos no carrinho. Pago, baixa 6 e só 6; com
// 5 no estoque, não vende.

// boosterLots é o checkout de teste com um booster em lotes do tamanho pedido e outro
// selado ao lado, que a venda não pode tocar.
func boosterLots(t *testing.T, lots ...int) *kitFixture {
	t.Helper()
	k := &kitFixture{checkoutFixture: checkoutServer(t)}
	listings := map[string]trades.Listing{}
	add := func(tr trades.Trade) trades.Trade {
		t.Helper()
		tr.Kind, tr.Set, tr.BuyBRL, tr.Status = "sealed", "SEALED", 15, "holding"
		got, err := k.store.Add(tr)
		if err != nil {
			t.Fatal(err)
		}
		listings[got.ID] = trades.Listing{AskBRL: 30, Listed: true}
		return got
	}
	for i, qty := range lots {
		add(trades.Trade{Name: "(JAP) Booster 30 Anos", Qty: qty, BuyDate: "2026-09-0" + string(rune('1'+i))})
	}
	add(trades.Trade{Name: "(JAP) Booster Coleção 151", Qty: 9, BuyDate: "2026-08-01"})
	if _, err := k.store.SetListings(listings); err != nil {
		t.Fatal(err)
	}
	return k
}

// packCount conta as unidades do booster da venda; others, as de todo o resto do estoque.
func (k *kitFixture) packCount(t *testing.T) (held, sold, others int) {
	t.Helper()
	all, err := k.store.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, tr := range all {
		switch {
		case trades.SKU("onepiece", tr) != packSKU:
			if tr.Status == "holding" {
				others += tr.Qty
			}
		case tr.Status == "sold":
			sold += tr.Qty
		default:
			held += tr.Qty
		}
	}
	return held, sold, others
}

func (k *kitFixture) wantPacks(t *testing.T, held, sold int) {
	t.Helper()
	// 9 do outro booster e 3 das cartas da fixture: nunca mudam.
	if h, s, o := k.packCount(t); h != held || s != sold || o != 12 {
		t.Fatalf("estoque %d, vendidos %d, outros %d; quero %d, %d e 12", h, s, o, held, sold)
	}
}

func TestPaidSixTakesExactlySix(t *testing.T) {
	for name, tc := range map[string]struct {
		lots []int
		left int
	}{
		"um lote com sobra":         {[]int{10}, 4},
		"seis contados":             {[]int{6}, 0},
		"dois lotes, um não basta":  {[]int{4, 5}, 3},
		"três lotes, o último fica": {[]int{1, 5, 7}, 7},
	} {
		t.Run(name, func(t *testing.T) {
			k := boosterLots(t, tc.lots...)
			o := k.placeOrder(t, kitOrderBody(0, orderLine(packSKU, 6, 3000)))
			if l := o.Lines[0]; l.Qty != 6 || l.StockUnits() != 6 || o.Totals.ItemsBRL != 180 {
				t.Fatalf("pedido: %+v, itens R$ %v", l, o.Totals.ItemsBRL)
			}
			k.wantPacks(t, tc.left+6, 0)

			if got := k.pay(t, o); got.Status != orders.StatusPaid || got.Notes != "" {
				t.Fatalf("pago: %s, nota %q", got.Status, got.Notes)
			}
			k.wantPacks(t, tc.left, 6)

			// O Mercado Pago repete o aviso: não baixa de novo.
			k.pay(t, o)
			k.wantPacks(t, tc.left, 6)
		})
	}
}

func TestSixWithFiveInStockDoesNotSell(t *testing.T) {
	for name, lots := range map[string][]int{"um lote": {5}, "dois lotes": {2, 3}} {
		t.Run(name, func(t *testing.T) {
			k := boosterLots(t, lots...)
			rec := k.do(t, http.MethodPost, "/api/orders", kitOrderBody(0, orderLine(packSKU, 6, 3000)), storefrontHeaders())
			if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "out_of_stock") || !strings.Contains(rec.Body.String(), `"available":5`) {
				t.Fatalf("6 de 5: %d %s", rec.Code, rec.Body.String())
			}
			if all, _ := k.s.Checkout.Orders.List(); len(all) != 0 || len(k.gw.prefs) != 0 {
				t.Fatalf("recusado não cria pedido nem cobrança: %d pedidos, %d cobranças", len(all), len(k.gw.prefs))
			}
			k.wantPacks(t, 5, 0)
		})
	}
}

// Com 11, o primeiro reserva 6 sem pagar e sobram 5: o segundo comprador não leva 6.
func TestSixReservedLeavesFiveForTheNextBuyer(t *testing.T) {
	k := boosterLots(t, 11)
	first := k.placeOrder(t, kitOrderBody(0, orderLine(packSKU, 6, 3000)))
	rec := k.do(t, http.MethodPost, "/api/orders", kitOrderBody(1, orderLine(packSKU, 6, 3000)), storefrontHeaders())
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), `"available":5`) {
		t.Fatalf("segundo comprador: %d %s", rec.Code, rec.Body.String())
	}
	k.pay(t, first)
	k.wantPacks(t, 5, 6)
}

// O pedido de 6 entra com 6 no estoque, e 1 sai no balcão antes do pagamento: sobram 5.
// O pago fica sem estoque, para a loja resolver, e não baixa nenhum dos 5.
func TestSixPaidWithFiveLeftTakesNone(t *testing.T) {
	k := boosterLots(t, 6)
	o := k.placeOrder(t, kitOrderBody(0, orderLine(packSKU, 6, 3000)))
	all, err := k.store.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, tr := range all {
		if trades.SKU("onepiece", tr) == packSKU {
			if _, err := k.store.Sell(tr.ID, trades.Sale{Qty: 1, SellPrice: 30, SellDate: "2026-09-10", Channel: "balcao"}); err != nil {
				t.Fatal(err)
			}
		}
	}
	k.wantPacks(t, 5, 1)
	if got := k.pay(t, o); got.Status != orders.StatusOversold || got.Notes == "" {
		t.Fatalf("pago com 5 no estoque: %s, nota %q", got.Status, got.Notes)
	}
	k.wantPacks(t, 5, 1)
}
