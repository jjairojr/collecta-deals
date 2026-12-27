package api

import (
	"io"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"

	"opdeals/internal/logx"
	"opdeals/internal/orders"
	"opdeals/internal/trades"
)

// G1023: no painel, a baixa grava no estoque e o arquivo de pedidos falha ao gravar
// depois. A nova tentativa (outro código de envio) reaproveita a venda já gravada, como
// o aviso do Mercado Pago faz (G393), e não vende de novo. Só dado fictício.

const caseSKU = "sealed|onepiece|case op18|||"

// ordersInOwnDir troca o arquivo de pedidos por um numa pasta própria, que o teste
// pode deixar só de leitura sem travar o estoque.
func ordersInOwnDir(t *testing.T, f *checkoutFixture) string {
	t.Helper()
	dir := filepath.Join(t.TempDir(), "pedidos")
	if err := os.Mkdir(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	f.s.Checkout.Orders = orders.NewStore(filepath.Join(dir, "orders.json"), logx.New(io.Discard))
	return dir
}

func oversoldOrder(t *testing.T, f *checkoutFixture, line orders.Line) orders.Order {
	t.Helper()
	now := time.Now()
	o := f.seed(t, orders.Order{
		ID: "pedido-g1023", Number: 9, CreatedAt: now, ExpiresAt: now.Add(time.Hour),
		Buyer:  orders.Buyer{Name: "Ana Exemplo"},
		Lines:  []orders.Line{line},
		Totals: orders.Totals{ItemsBRL: line.UnitBRL * float64(line.Qty), TotalBRL: line.UnitBRL * float64(line.Qty)},
	})
	o, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) { x.Status = orders.StatusOversold })
	if err != nil {
		t.Fatal(err)
	}
	return o
}

func patchPaid(t *testing.T, f *checkoutFixture, id, code string) (int, string) {
	t.Helper()
	h := map[string]string{"X-Admin-Token": "admin", writeCodeHeader: code, writeAttemptHeader: "1"}
	rec := f.do(t, http.MethodPatch, "/api/orders/"+id, map[string]string{"status": "paid"}, h)
	return rec.Code, rec.Body.String()
}

func g1023Sold(t *testing.T, st *trades.Store, sku string) int {
	t.Helper()
	all, err := st.List()
	if err != nil {
		t.Fatal(err)
	}
	n := 0
	for _, tr := range all {
		if tr.Status == "sold" && trades.SKU("onepiece", tr) == sku {
			n += tr.Qty
		}
	}
	return n
}

func TestPanelRetryAfterOrderWriteFailsSellsOnce(t *testing.T) {
	cases := []struct {
		name  string
		setup func(t *testing.T) (*checkoutFixture, orders.Line, func(t *testing.T))
	}{
		{"carta avulsa", func(t *testing.T) (*checkoutFixture, orders.Line, func(t *testing.T)) {
			f := checkoutServer(t)
			return f, orders.Line{SKU: teachSKU, Game: "onepiece", Name: "Teach", Qty: 2, UnitBRL: 250}, func(*testing.T) {}
		}},
		{"caixa aberta pelo pedido", func(t *testing.T) (*checkoutFixture, orders.Line, func(t *testing.T)) {
			p := packServer(t, 1)
			// 1 caixa solta e 1 que sai do case: o case abre na primeira tentativa.
			return p.checkoutFixture, orders.Line{SKU: linkBoxSKU, Game: "onepiece", Kind: "sealed", Name: "Box OP18", Qty: 2, UnitBRL: 700}, func(t *testing.T) {
				if got := p.held(t, caseSKU); got != 1 {
					t.Fatalf("cases no estoque = %d, quero 1 (abriu uma vez só)", got)
				}
			}
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f, line, after := tc.setup(t)
			dir := ordersInOwnDir(t, f)
			o := oversoldOrder(t, f, line)
			if os.Geteuid() == 0 {
				t.Skip("como root a pasta só de leitura ainda grava")
			}
			if err := os.Chmod(dir, 0o500); err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { os.Chmod(dir, 0o755) })

			if code, body := patchPaid(t, f, o.ID, "11111111-2222-3333-4444-555555555555"); code != http.StatusInternalServerError {
				t.Fatalf("1ª tentativa: %d %s", code, body)
			}
			if n := g1023Sold(t, f.store, line.SKU); n != line.Qty {
				t.Fatalf("depois da falha, vendidas = %d, quero %d (a baixa grava antes do pedido)", n, line.Qty)
			}

			if err := os.Chmod(dir, 0o755); err != nil {
				t.Fatal(err)
			}
			if code, body := patchPaid(t, f, o.ID, "11111111-2222-3333-4444-666666666666"); code != http.StatusOK {
				t.Fatalf("2ª tentativa: %d %s", code, body)
			}
			got, err := f.s.Checkout.Orders.Get(o.ID)
			if err != nil {
				t.Fatal(err)
			}
			if got.Status != orders.StatusPaid {
				t.Fatalf("pedido = %s", got.Status)
			}
			if n := g1023Sold(t, f.store, line.SKU); n != line.Qty {
				t.Fatalf("vendidas = %d, quero %d: a 2ª tentativa vendeu de novo", n, line.Qty)
			}
			covered, lost := soldFor(g1023List(t, f.store), got.Lines[0].TradeIDs)
			if lost != "" || covered != line.Qty {
				t.Fatalf("o pedido guarda %d unidades (%q), quero %d", covered, lost, line.Qty)
			}
			after(t)
		})
	}
}

func g1023List(t *testing.T, st *trades.Store) []trades.Trade {
	t.Helper()
	all, err := st.List()
	if err != nil {
		t.Fatal(err)
	}
	return all
}

// O painel agora reaproveita vendas pelo mesmo filtro do aviso (G393): não pega de
// novo a venda que o pedido já guarda, nem a de outro canal com o mesmo nome.
func TestPanelAdoptSkipsClaimedAndOtherChannel(t *testing.T) {
	f := checkoutServer(t)
	a := f.createOrder(t)
	buyer := siteBuyer(&a)
	mine, err := f.store.Sell(f.newer.ID, trades.Sale{Qty: 1, SellPrice: 250, SellCurrency: "BRL", SellDate: "2026-12-23", Buyer: buyer, Channel: trades.ChannelSite})
	if err != nil {
		t.Fatal(err)
	}
	counter, err := f.store.Sell(f.older.ID, trades.Sale{Qty: 1, SellPrice: 260, SellCurrency: "BRL", SellDate: "2026-12-23", Buyer: buyer, Channel: trades.ChannelBalcao})
	if err != nil {
		t.Fatal(err)
	}
	a.Lines[0].TradeIDs = []string{mine.ID}
	if err := f.s.adoptRecordedSales(&a); err != nil {
		t.Fatal(err)
	}
	got := a.Lines[0].TradeIDs
	if len(got) != 1 || got[0] != mine.ID {
		t.Fatalf("TradeIDs = %v, quero só %s (a de balcão %s fica de fora)", got, mine.ID, counter.ID)
	}
}
