package api

import (
	"io"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"testing"

	"opdeals/internal/game"
	"opdeals/internal/logx"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/trades"
)

// G949, caso sem baixa: pedido oversold em que nada foi vendido (a 2ª linha saiu no
// balcão antes do pagamento). Estorno ou cancelamento, pelo Mercado Pago ou pelo painel,
// não devolve nada ao estoque e deixa StockReturnedAt vazio: não houve baixa a desfazer.
// O status depois do aviso do MP não é conferido aqui, porque a G949 (#442) o muda.

type vazioFixture struct {
	*checkoutFixture
	pokeStore *trades.Store
	pika      trades.Trade
}

const vazioPayID = 70

// vazioOversold monta o pedido Teach (R$ 250) + Pikachu (R$ 40), vende o Pikachu no
// balcão e paga: o pedido fica oversold, sem nenhuma baixa.
func vazioOversold(t *testing.T) (*vazioFixture, orders.Order) {
	t.Helper()
	f := checkoutServer(t)
	dir := filepath.Join(t.TempDir(), "pokemon")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	st := trades.NewStore(filepath.Join(dir, "trades.json"), logx.New(io.Discard))
	f.s.games["pokemon"] = &GameStack{Game: game.Game{ID: "pokemon", Name: "Pokémon"}, Trades: st}
	pika, err := st.Add(trades.Trade{Number: "025", Name: "Pikachu", Set: "SV", Qty: 1, BuyBRL: 10, BuyDate: "2026-09-01", Status: "holding"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.SetListings(map[string]trades.Listing{pika.ID: {AskBRL: 40, Listed: true}}); err != nil {
		t.Fatal(err)
	}
	vf := &vazioFixture{checkoutFixture: f, pokeStore: st, pika: pika}
	body := validOrderBody(1, 25000)
	body["lines"] = []map[string]interface{}{
		{"sku": teachSKU, "qty": 1, "unitCents": 25000},
		{"sku": trades.SKU("pokemon", pika), "qty": 1, "unitCents": 4000},
	}
	o := f.createWith(t, body)
	if len(o.Lines) != 2 || o.Totals.TotalBRL != 302 {
		t.Fatalf("pedido = %+v %+v", o.Lines, o.Totals)
	}
	if _, err := st.Sell(pika.ID, trades.Sale{Qty: 1, SellPrice: 40, SellCurrency: "BRL", SellDate: "2026-12-22", Buyer: "balcão"}); err != nil {
		t.Fatal(err)
	}
	paid := vf.mp(t, o.ID, "approved")
	if paid.Status != orders.StatusOversold || paid.MP.PaymentID != vazioPayID || paid.HoldsStock() || !paid.StockReturnedAt.IsZero() {
		t.Fatalf("pago = %s %d %+v %v", paid.Status, paid.MP.PaymentID, paid.Lines, paid.StockReturnedAt)
	}
	vf.assertStockUntouched(t)
	return vf, paid
}

func (f *vazioFixture) mp(t *testing.T, orderID, status string) orders.Order {
	t.Helper()
	f.gw.payments[vazioPayID] = mercadopago.Payment{ID: vazioPayID, Status: status, ExternalReference: orderID, AmountBRL: 302, Method: "pix"}
	if rec := f.webhook(t, strconv.Itoa(vazioPayID), testWebhookSecret); rec.Code != http.StatusOK {
		t.Fatalf("aviso: %d %s", rec.Code, rec.Body.String())
	}
	got, err := f.s.Checkout.Orders.Get(orderID)
	if err != nil {
		t.Fatal(err)
	}
	return got
}

// assertStockUntouched: Teach com as 3 unidades, nenhuma venda do site, Pikachu vendido no balcão.
func (f *vazioFixture) assertStockUntouched(t *testing.T) {
	t.Helper()
	for name, st := range map[string]*trades.Store{"onepiece": f.store, "pokemon": f.pokeStore} {
		all, err := st.List()
		if err != nil {
			t.Fatal(err)
		}
		holding, site, counter := 0, 0, 0
		for _, tr := range all {
			switch {
			case tr.Status == "holding":
				holding += tr.Qty
			case tr.Status == "sold" && trades.ChannelOf(tr) == trades.ChannelSite:
				site += tr.Qty
			case tr.Status == "sold":
				counter += tr.Qty
			}
		}
		want := [3]int{3, 0, 0}
		if name == "pokemon" {
			want = [3]int{0, 0, 1}
		}
		if got := [3]int{holding, site, counter}; got != want {
			t.Fatalf("%s: estoque/site/balcão = %v, quer %v", name, got, want)
		}
	}
}

// assertNothingReturned: sem baixa e sem devolução em nenhuma linha, StockReturnedAt vazio.
func assertNothingReturned(t *testing.T, got orders.Order) {
	t.Helper()
	if !got.StockReturnedAt.IsZero() {
		t.Fatalf("StockReturnedAt = %v, quer vazio (nada foi baixado)", got.StockReturnedAt)
	}
	for i, l := range got.Lines {
		if len(l.TradeIDs) != 0 || len(l.ReturnedTradeIDs) != 0 {
			t.Fatalf("linha %d = %+v", i, l)
		}
	}
}

func TestOversoldNothingSoldMPRefundLeavesStockReturnedAtEmpty(t *testing.T) {
	for _, st := range []string{"refunded", "charged_back"} {
		t.Run(st, func(t *testing.T) {
			f, paid := vazioOversold(t)
			got := f.mp(t, paid.ID, st)
			assertNothingReturned(t, got)
			if got.Notes != paid.Notes || got.MP.PaymentID != vazioPayID {
				t.Fatalf("pedido = %q %d, antes %q", got.Notes, got.MP.PaymentID, paid.Notes)
			}
			f.assertStockUntouched(t)

			again := f.mp(t, paid.ID, st)
			if again.Status != got.Status || again.Notes != got.Notes || !again.StockReturnedAt.Equal(got.StockReturnedAt) ||
				!reflect.DeepEqual(again.Lines, got.Lines) {
				t.Fatalf("aviso repetido mudou: %s %q %+v", again.Status, again.Notes, again.Lines)
			}
			f.assertStockUntouched(t)
		})
	}
}

func TestOversoldNothingSoldPanelLeavesStockReturnedAtEmpty(t *testing.T) {
	for _, to := range []orders.Status{orders.StatusRefunded, orders.StatusCancelled} {
		t.Run(string(to), func(t *testing.T) {
			f, paid := vazioOversold(t)
			if rec := f.do(t, http.MethodPatch, "/api/orders/"+paid.ID, map[string]string{"status": string(to)}, adminHeaders); rec.Code != http.StatusOK {
				t.Fatalf("painel: %d %s", rec.Code, rec.Body.String())
			}
			panel, err := f.s.Checkout.Orders.Get(paid.ID)
			if err != nil {
				t.Fatal(err)
			}
			if panel.Status != to {
				t.Fatalf("status = %s, quer %s", panel.Status, to)
			}
			assertNothingReturned(t, panel)
			f.assertStockUntouched(t)

			// O estorno no MP depois do painel não muda o pedido.
			got := f.mp(t, paid.ID, "refunded")
			if got.Status != panel.Status || got.Notes != panel.Notes || !reflect.DeepEqual(got.Lines, panel.Lines) {
				t.Fatalf("aviso depois do painel mudou: %s %q %+v", got.Status, got.Notes, got.Lines)
			}
			assertNothingReturned(t, got)
			f.assertStockUntouched(t)
		})
	}
}
