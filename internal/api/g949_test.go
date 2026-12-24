package api

import (
	"io"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"testing"

	"opdeals/internal/game"
	"opdeals/internal/logx"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/trades"
)

// G949: estorno ou chargeback no Mercado Pago de um pedido oversold com baixa parcial.
//
// O pedido tem uma carta de One Piece e uma de Pokémon, cada uma no estoque do seu jogo.
// No pago, a baixa da 1ª linha passa e a da 2ª falha (a pasta do Pokémon fica sem escrita):
// o pedido fica oversold com a 1ª linha vendida. O aviso refunded ou charged_back do
// pagamento do pedido devolve essa linha; outro pagamento, aviso repetido e pedido já
// estornado não mexem em nada.

type g949Fixture struct {
	*checkoutFixture
	pokeDir   string
	pokeStore *trades.Store
	pika      trades.Trade
	pikaSKU   string
}

func g949Server(t *testing.T) *g949Fixture {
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
	return &g949Fixture{checkoutFixture: f, pokeDir: dir, pokeStore: st, pika: pika, pikaSKU: trades.SKU("pokemon", pika)}
}

// g949Order: 1 Teach (R$ 250) e 1 Pikachu (R$ 40), frete R$ 12, total R$ 302.
func (f *g949Fixture) g949Order(t *testing.T) orders.Order {
	t.Helper()
	body := validOrderBody(1, 25000)
	body["lines"] = []map[string]interface{}{
		{"sku": teachSKU, "qty": 1, "unitCents": 25000},
		{"sku": f.pikaSKU, "qty": 1, "unitCents": 4000},
	}
	o := f.createWith(t, body)
	if len(o.Lines) != 2 || o.Lines[0].Game != "onepiece" || o.Lines[1].Game != "pokemon" || o.Totals.TotalBRL != 302 {
		t.Fatalf("pedido = %+v %+v", o.Lines, o.Totals)
	}
	return o
}

// notify manda o aviso do pagamento id com o status dado e devolve o pedido gravado.
func (f *g949Fixture) notify(t *testing.T, orderID string, id int64, status string) orders.Order {
	t.Helper()
	f.gw.payments[id] = mercadopago.Payment{ID: id, Status: status, ExternalReference: orderID, AmountBRL: 302, Method: "pix"}
	if rec := f.webhook(t, strconv.FormatInt(id, 10), testWebhookSecret); rec.Code != http.StatusOK {
		t.Fatalf("aviso: %d %s", rec.Code, rec.Body.String())
	}
	got, err := f.s.Checkout.Orders.Get(orderID)
	if err != nil {
		t.Fatal(err)
	}
	return got
}

func g949SiteSales(t *testing.T, st *trades.Store) []trades.Trade {
	t.Helper()
	all, err := st.List()
	if err != nil {
		t.Fatal(err)
	}
	out := make([]trades.Trade, 0)
	for _, tr := range all {
		if tr.Status == "sold" && trades.ChannelOf(tr) == trades.ChannelSite {
			out = append(out, tr)
		}
	}
	return out
}

func g949Holding(t *testing.T, st *trades.Store) int {
	t.Helper()
	all, err := st.List()
	if err != nil {
		t.Fatal(err)
	}
	n := 0
	for _, tr := range all {
		if tr.Status == "holding" {
			n += tr.Qty
		}
	}
	return n
}

const g949PayID = 60

// g949Partial monta o oversold com a Teach vendida como ele ficava antes da G679 (#291):
// a baixa do Pikachu falhava e o pedido virava oversold. Desde a G679 essa falha deixa o
// pagamento esperando a baixa; os oversold de antes seguem no arquivo, e é deles que o
// estorno da G949 cuida. O aviso com a pasta sem escrita vende a Teach e marca a espera;
// a marca vira à mão o oversold antigo, com a nota da baixa que falhou.
func g949Partial(t *testing.T) (*g949Fixture, orders.Order) {
	t.Helper()
	if os.Geteuid() == 0 {
		t.Skip("como root a pasta sem escrita ainda grava")
	}
	f := g949Server(t)
	o := f.g949Order(t)
	if err := os.Chmod(f.pokeDir, 0o500); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chmod(f.pokeDir, 0o755) })
	f.gw.payments[g949PayID] = mercadopago.Payment{ID: g949PayID, Status: "approved", ExternalReference: o.ID, AmountBRL: 302, Method: "pix"}
	if rec := f.webhook(t, strconv.FormatInt(g949PayID, 10), testWebhookSecret); rec.Code != http.StatusInternalServerError {
		t.Fatalf("aviso: %d %s", rec.Code, rec.Body.String())
	}
	if err := os.Chmod(f.pokeDir, 0o755); err != nil {
		t.Fatal(err)
	}
	got, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) {
		if x.StockPending == nil {
			return
		}
		x.StockPending = nil
		x.Status = orders.StatusOversold
		x.Notes = appendNote(x.Notes, "baixa falhou em "+f.pika.ID+": permission denied")
	})
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != orders.StatusOversold || got.MP.PaymentID != g949PayID || !strings.Contains(got.Notes, "baixa falhou em "+f.pika.ID) {
		t.Fatalf("pedido = %s %d %q", got.Status, got.MP.PaymentID, got.Notes)
	}
	if len(got.Lines[0].TradeIDs) != 1 || len(got.Lines[1].TradeIDs) != 0 {
		t.Fatalf("baixa parcial = %+v", got.Lines)
	}
	if op, pk := g949SiteSales(t, f.store), g949SiteSales(t, f.pokeStore); len(op) != 1 || len(pk) != 0 {
		t.Fatalf("vendas = %+v %+v", op, pk)
	}
	if h := g949Holding(t, f.store); h != 2 {
		t.Fatalf("Teach em estoque = %d, quer 2", h)
	}
	return f, got
}

// assertReturned confere que a 1ª linha voltou ao estoque e que a 2ª, que falhou, não foi tocada.
func (f *g949Fixture) assertReturned(t *testing.T, before, got orders.Order, mpStatus string) {
	t.Helper()
	first := before.Lines[0].TradeIDs[0]
	if got.Status != orders.StatusRefunded || got.MP.Status != mpStatus || got.MP.PaymentID != g949PayID {
		t.Fatalf("pedido = %s mp=%s %d", got.Status, got.MP.Status, got.MP.PaymentID)
	}
	if got.HoldsStock() || got.StockReturnedAt.IsZero() {
		t.Fatalf("estoque do pedido = %+v devolvido em %v", got.Lines, got.StockReturnedAt)
	}
	if r := got.Lines[0].ReturnedTradeIDs; len(r) != 1 || r[0] != first {
		t.Fatalf("1ª linha devolvida = %v, quer [%s]", r, first)
	}
	if l := got.Lines[1]; len(l.TradeIDs) != 0 || len(l.ReturnedTradeIDs) != 0 {
		t.Fatalf("2ª linha mexida = %+v", l)
	}
	if got.Notes != before.Notes {
		t.Fatalf("nota mudou: %q → %q", before.Notes, got.Notes)
	}
	if op := g949SiteSales(t, f.store); len(op) != 0 {
		t.Fatalf("Teach ainda vendida: %+v", op)
	}
	if h := g949Holding(t, f.store); h != 3 {
		t.Fatalf("Teach em estoque = %d, quer 3", h)
	}
	if pk := g949SiteSales(t, f.pokeStore); len(pk) != 0 || g949Holding(t, f.pokeStore) != 1 {
		t.Fatalf("Pikachu mexido: vendas %+v", pk)
	}
}

func TestOversoldRefundReturnsSoldLine(t *testing.T) {
	for _, st := range []string{"refunded", "charged_back"} {
		t.Run(st, func(t *testing.T) {
			f, o := g949Partial(t)
			got := f.notify(t, o.ID, g949PayID, st)
			f.assertReturned(t, o, got, st)
		})
	}
}

// Aviso repetido, também trocando refunded por charged_back: sem segunda devolução e
// sem nota nova.
func TestOversoldRefundRepeatedChangesNothing(t *testing.T) {
	for _, again := range []string{"refunded", "charged_back"} {
		t.Run(again, func(t *testing.T) {
			f, o := g949Partial(t)
			first := f.notify(t, o.ID, g949PayID, "refunded")
			f.assertReturned(t, o, first, "refunded")
			got := f.notify(t, o.ID, g949PayID, again)
			if got.Status != first.Status || got.MP.Status != first.MP.Status || got.Notes != first.Notes ||
				!got.StockReturnedAt.Equal(first.StockReturnedAt) || !reflect.DeepEqual(got.Lines, first.Lines) {
				t.Fatalf("aviso repetido mudou o pedido:\n antes %s %s %q %+v\n depois %s %s %q %+v",
					first.Status, first.MP.Status, first.Notes, first.Lines, got.Status, got.MP.Status, got.Notes, got.Lines)
			}
			f.assertReturned(t, o, got, "refunded")
		})
	}
}

// Estorno de outra tentativa de pagamento não devolve o que o pagamento do pedido comprou.
func TestOversoldRefundOfOtherPaymentKeepsStock(t *testing.T) {
	for _, st := range []string{"refunded", "charged_back"} {
		t.Run(st, func(t *testing.T) {
			f, o := g949Partial(t)
			got := f.notify(t, o.ID, g949PayID+1, st)
			if got.Status != orders.StatusOversold || got.MP.PaymentID != g949PayID || got.MP.Status != "approved" {
				t.Fatalf("pedido = %s %d %s", got.Status, got.MP.PaymentID, got.MP.Status)
			}
			if !reflect.DeepEqual(got.Lines, o.Lines) || got.Notes != o.Notes || !got.StockReturnedAt.IsZero() {
				t.Fatalf("outro pagamento mexeu: %+v %q", got.Lines, got.Notes)
			}
			if op := g949SiteSales(t, f.store); len(op) != 1 {
				t.Fatalf("Teach devolvida por outro pagamento: %+v", op)
			}
		})
	}
}

// O caminho oversold + approved fica igual: aviso repetido não vende de novo nem devolve.
// Status que não é estorno também não mexe.
func TestOversoldOtherStatusesChangeNothing(t *testing.T) {
	for _, st := range []string{"approved", "in_process", "pending", "rejected", "cancelled"} {
		t.Run(st, func(t *testing.T) {
			f, o := g949Partial(t)
			got := f.notify(t, o.ID, g949PayID, st)
			if got.Status != orders.StatusOversold || got.MP.Status != "approved" || !reflect.DeepEqual(got.Lines, o.Lines) ||
				got.Notes != o.Notes || !got.StockReturnedAt.IsZero() {
				t.Fatalf("pedido = %s %s %+v %q", got.Status, got.MP.Status, got.Lines, got.Notes)
			}
			if op, pk := g949SiteSales(t, f.store), g949SiteSales(t, f.pokeStore); len(op) != 1 || len(pk) != 0 {
				t.Fatalf("vendas = %+v %+v", op, pk)
			}
		})
	}
}

// Pedido já estornado no painel: o aviso do Mercado Pago depois não devolve de novo.
func TestRefundedInPanelThenMPRefundChangesNothing(t *testing.T) {
	f, o := g949Partial(t)
	admin := map[string]string{"X-Admin-Token": "admin"}
	if rec := f.do(t, http.MethodPatch, "/api/orders/"+o.ID, map[string]string{"status": "refunded"}, admin); rec.Code != http.StatusOK {
		t.Fatalf("painel: %d %s", rec.Code, rec.Body.String())
	}
	panel, err := f.s.Checkout.Orders.Get(o.ID)
	if err != nil {
		t.Fatal(err)
	}
	if panel.Status != orders.StatusRefunded || len(panel.Lines[0].ReturnedTradeIDs) != 1 {
		t.Fatalf("painel = %s %+v", panel.Status, panel.Lines)
	}
	got := f.notify(t, o.ID, g949PayID, "refunded")
	if got.Status != orders.StatusRefunded || got.MP.Status != panel.MP.Status || got.Notes != panel.Notes ||
		!got.StockReturnedAt.Equal(panel.StockReturnedAt) || !reflect.DeepEqual(got.Lines, panel.Lines) {
		t.Fatalf("aviso depois do painel mudou: %s %s %q %+v", got.Status, got.MP.Status, got.Notes, got.Lines)
	}
	if h := g949Holding(t, f.store); h != 3 {
		t.Fatalf("Teach em estoque = %d, quer 3", h)
	}
}

// Oversold sem nenhuma baixa (a 2ª linha sumiu antes do pago): o estorno só muda o status.
func TestOversoldNothingSoldRefund(t *testing.T) {
	f := g949Server(t)
	o := f.g949Order(t)
	if _, err := f.pokeStore.Sell(f.pika.ID, trades.Sale{Qty: 1, SellPrice: 40, SellCurrency: "BRL", SellDate: "2026-12-22", Buyer: "balcão"}); err != nil {
		t.Fatal(err)
	}
	paid := f.notify(t, o.ID, g949PayID, "approved")
	if paid.Status != orders.StatusOversold || paid.HoldsStock() || len(g949SiteSales(t, f.store)) != 0 {
		t.Fatalf("pago = %s %+v", paid.Status, paid.Lines)
	}
	got := f.notify(t, o.ID, g949PayID, "refunded")
	if got.Status != orders.StatusRefunded || got.Notes != paid.Notes || len(got.Lines[0].ReturnedTradeIDs) != 0 || len(got.Lines[1].ReturnedTradeIDs) != 0 {
		t.Fatalf("estorno = %s %q %+v", got.Status, got.Notes, got.Lines)
	}
	if h, pk := g949Holding(t, f.store), g949Holding(t, f.pokeStore); h != 3 || pk != 0 {
		t.Fatalf("estoque = Teach %d Pikachu %d", h, pk)
	}
}

// Pedido oversold sem PaymentID gravado: o primeiro aviso de estorno vira o pagamento do
// pedido e devolve a baixa.
func TestOversoldWithoutPaymentIDRefund(t *testing.T) {
	f, o := g949Partial(t)
	cleared, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) { x.MP.PaymentID = 0 })
	if err != nil {
		t.Fatal(err)
	}
	if cleared.MP.PaymentID != 0 {
		t.Fatalf("PaymentID = %d", cleared.MP.PaymentID)
	}
	got := f.notify(t, o.ID, g949PayID, "charged_back")
	f.assertReturned(t, o, got, "charged_back")
}
