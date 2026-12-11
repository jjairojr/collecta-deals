package api

import (
	"fmt"
	"net/http"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/trades"
)

func (f *checkoutFixture) counterSale(id string, qty int) error {
	_, err := f.store.Sell(id, trades.Sale{Qty: qty, SellPrice: 200 * float64(qty), SellCurrency: "BRL", Buyer: "balcão", Channel: trades.ChannelBalcao})
	return err
}

func (f *checkoutFixture) restock() error {
	lot, err := f.store.Add(trades.Trade{Number: "OP16-080", Name: "Teach", Set: "OP16", Qty: 2, BuyBRL: 100, BuyDate: "2026-12-01", Status: "holding"})
	if err != nil {
		return err
	}
	_, err = f.store.SetListings(map[string]trades.Listing{lot.ID: {AskBRL: 250, Listed: true}})
	return err
}

// siteUnits adds up what the order sold and checks that the ledger agrees with
// it: every unit at the order's price and no sale outside the order.
func (f *checkoutFixture) siteUnits(t *testing.T, o orders.Order) int {
	t.Helper()
	mine := make(map[string]bool)
	for _, id := range o.Lines[0].TradeIDs {
		if mine[id] {
			t.Fatalf("sale %s is twice in the order", id)
		}
		mine[id] = true
	}
	units, found := 0, 0
	for _, tr := range f.soldTrades(t) {
		if tr.Channel != trades.ChannelSite {
			continue
		}
		if !mine[tr.ID] {
			t.Fatalf("site sale outside the order: %+v", tr)
		}
		if tr.SellPrice != 250*float64(tr.Qty) {
			t.Fatalf("%d units for %.2f", tr.Qty, tr.SellPrice)
		}
		found++
		units += tr.Qty
	}
	if found != len(mine) {
		t.Fatalf("order has %d sales, ledger has %d", len(mine), found)
	}
	return units
}

func (f *checkoutFixture) allUnits(t *testing.T) int {
	t.Helper()
	units, _ := f.holdingUnits(t)
	for _, tr := range f.soldTrades(t) {
		units += tr.Qty
	}
	return units
}

func TestOrderChoosesAgainWhenTheLotChanges(t *testing.T) {
	cases := []struct {
		name  string
		setup func(*checkoutFixture) error
		moved func(*checkoutFixture) error
		sold  int
		note  string
	}{
		{
			name:  "lot sold, another one covers",
			moved: func(f *checkoutFixture) error { return f.counterSale(f.older.ID, 1) },
			sold:  2,
		},
		{
			name: "lot merged into another",
			moved: func(f *checkoutFixture) error {
				_, err := f.store.Merge([]string{f.older.ID, f.newer.ID})
				return err
			},
			sold: 2,
		},
		{
			name:  "second lot gone after the first sale",
			moved: func(f *checkoutFixture) error { return f.counterSale(f.newer.ID, 2) },
			sold:  1,
			note:  "o estoque mudou durante a baixa: sem estoque para Teach x1",
		},
		{
			name:  "lot shrank and nothing else covers",
			setup: func(f *checkoutFixture) error { return f.counterSale(f.older.ID, 1) },
			moved: func(f *checkoutFixture) error { return f.counterSale(f.newer.ID, 1) },
			sold:  0,
			note:  "o estoque mudou durante a baixa: sem estoque para Teach x2",
		},
		{
			name: "lot shrank and another one completes",
			setup: func(f *checkoutFixture) error {
				if err := f.restock(); err != nil {
					return err
				}
				return f.counterSale(f.older.ID, 1)
			},
			moved: func(f *checkoutFixture) error { return f.counterSale(f.newer.ID, 1) },
			sold:  2,
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f := checkoutServer(t)
			o := f.createOrder(t)
			if c.setup != nil {
				if err := c.setup(f); err != nil {
					t.Fatal(err)
				}
			}
			total := f.allUnits(t)
			plan, _, short, err := f.s.planStock(o)
			if err != nil || short != "" {
				t.Fatalf("plan: %q %v", short, err)
			}
			if err := c.moved(f); err != nil {
				t.Fatal(err)
			}
			if note := f.s.sellStock(&o, plan, time.Now()); note != c.note {
				t.Fatalf("note = %q, want %q", note, c.note)
			}
			if got := f.siteUnits(t, o); got != c.sold {
				t.Fatalf("site sold %d, want %d", got, c.sold)
			}
			if got := f.allUnits(t); got != total {
				t.Fatalf("stock went from %d to %d units", total, got)
			}
		})
	}
}

// The counter, two notices of the same payment and the "paid" button, all at
// once. Whoever wins, the payment stays, the order is paid only with everything
// sold, and after a restock it sells only what was missing.
func TestPaidOrderAgainstCounterSales(t *testing.T) {
	paid, oversold := 0, 0
	for round := range 60 {
		f := checkoutServer(t)
		if round%2 == 0 {
			if err := f.store.Delete(f.older.ID); err != nil {
				t.Fatal(err)
			}
		}
		total := f.allUnits(t)
		o := f.createOrder(t)
		f.gw.payments[7] = mercadopago.Payment{ID: 7, Status: "approved", ExternalReference: o.ID, AmountBRL: 512, Method: "pix"}

		start := make(chan struct{})
		var wg sync.WaitGroup
		run := func(fn func()) {
			wg.Add(1)
			go func() {
				defer wg.Done()
				<-start
				fn()
			}()
		}
		for range 2 {
			run(func() { f.webhook(t, "7", testWebhookSecret) })
		}
		run(func() {
			f.do(t, http.MethodPatch, "/api/orders/"+o.ID, map[string]string{"status": "paid"}, adminHeaders)
		})
		run(func() {
			f.do(t, http.MethodPost, "/api/trades/"+f.newer.ID+"/sell?game=onepiece",
				map[string]any{"qty": 1 + round%3, "sellPrice": 200, "sellCurrency": "BRL", "buyer": "balcão", "channel": "balcao"}, adminHeaders)
		})
		close(start)
		wg.Wait()

		got, err := f.s.Checkout.Orders.Get(o.ID)
		if err != nil {
			t.Fatal(err)
		}
		if got.MP.PaymentID != 7 {
			t.Fatalf("round %d: payment lost: %+v", round, got)
		}
		units := f.siteUnits(t, got)
		if f.allUnits(t) != total {
			t.Fatalf("round %d: units went from %d to %d", round, total, f.allUnits(t))
		}
		switch got.Status {
		case orders.StatusPaid:
			paid++
			if units != 2 {
				t.Fatalf("round %d: paid with %d units", round, units)
			}
		case orders.StatusOversold:
			oversold++
			if units == 2 || !strings.Contains(got.Notes, "sem estoque") {
				t.Fatalf("round %d: oversold with %d units, notes %q", round, units, got.Notes)
			}
			if err := f.restock(); err != nil {
				t.Fatal(err)
			}
			if rec := f.do(t, http.MethodPatch, "/api/orders/"+o.ID, map[string]string{"status": "paid"}, adminHeaders); rec.Code != http.StatusOK {
				t.Fatalf("round %d: paid after restock: %d %s", round, rec.Code, rec.Body)
			}
			again, _ := f.s.Checkout.Orders.Get(o.ID)
			if n := f.siteUnits(t, again); again.Status != orders.StatusPaid || n != 2 {
				t.Fatalf("round %d: after restock %s with %d units", round, again.Status, n)
			}
		default:
			t.Fatalf("round %d: status %s", round, got.Status)
		}
	}
	t.Logf("paid %d, oversold %d", paid, oversold)
}

func TestSellMoreThanTheLotAnswersHowManyThereAre(t *testing.T) {
	s, st := queueServer(t)
	item := createTrade(t, s, "onepiece", strings.Replace(ligaItem, `"qty":3`, `"qty":2`, 1))
	before, _ := st.List()
	for _, body := range []string{
		`{"qty":3,"sellPrice":300,"sellCurrency":"BRL","channel":"balcao"}`,
		`{"qty":3,"sellCurrency":"BRL","writeOff":"aberto"}`,
	} {
		rec := sellTrade(t, s, item.ID, body)
		want := "Só há 2 neste lote e a venda pede 3. Nada foi gravado. Atualize a página."
		if rec.Code != http.StatusConflict || strings.TrimSpace(rec.Body.String()) != want {
			t.Fatalf("%s: %d %q", body, rec.Code, rec.Body)
		}
	}
	after, _ := st.List()
	if !reflect.DeepEqual(before, after) {
		t.Fatalf("ledger changed: %+v", after)
	}
	if got := pendingTasks(t, s); len(got) != 0 {
		t.Fatalf("queued %+v", got)
	}
	if rec := sellTrade(t, s, item.ID, fmt.Sprintf(`{"qty":%d,"sellPrice":300,"sellCurrency":"BRL","channel":"balcao"}`, item.Qty)); rec.Code != http.StatusOK {
		t.Fatalf("whole lot: %d %s", rec.Code, rec.Body)
	}
}
