package api

import (
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"opdeals/internal/game"
	"opdeals/internal/logx"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/purchases"
	"opdeals/internal/trades"
)

// Testes do caminho da compra quando uma gravação falha no meio. Só dado fictício.

// twoGameOrder põe um segundo jogo com ledger em pasta própria e um pedido pendente
// com 1 Teach (One Piece) e 1 carta do outro jogo, total R$ 260.
func twoGameOrder(t *testing.T, f *checkoutFixture) (id, dir string, other *trades.Store, lot trades.Trade) {
	t.Helper()
	dir = filepath.Join(t.TempDir(), "outro")
	if err := os.Mkdir(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	other = trades.NewStore(filepath.Join(dir, "trades.json"), logx.New(io.Discard))
	f.s.games["pokemon"] = &GameStack{Game: game.Game{ID: "pokemon", Name: "Pokémon"}, Trades: other}
	lot, err := other.Add(trades.Trade{Number: "EX-001", Name: "Outra Carta", Qty: 1, BuyBRL: 5, Status: "holding"})
	if err != nil {
		t.Fatal(err)
	}
	listed(t, other, lot)
	now := time.Now()
	o := f.seed(t, orders.Order{
		ID: "pedido-dois-jogos", Number: 7, Status: orders.StatusPending, CreatedAt: now, ExpiresAt: now.Add(time.Hour),
		Buyer: orders.Buyer{Name: "Ana Exemplo"},
		Lines: []orders.Line{
			{SKU: teachSKU, Game: "onepiece", Name: "Teach", Qty: 1, UnitBRL: 250},
			{SKU: trades.SKU("pokemon", lot), Game: "pokemon", Name: lot.Name, Qty: 1, UnitBRL: 10},
		},
		Totals: orders.Totals{ItemsBRL: 260, TotalBRL: 260},
	})
	return o.ID, dir, other, lot
}

func readOnly(t *testing.T, dir string) {
	t.Helper()
	if os.Geteuid() == 0 {
		t.Skip("como root a pasta só de leitura ainda grava")
	}
	if err := os.Chmod(dir, 0o500); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Chmod(dir, 0o755) })
}

func heldIn(t *testing.T, st *trades.Store) (held, sold int) {
	t.Helper()
	all, err := st.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, tr := range all {
		if tr.Status == "sold" {
			sold += tr.Qty
		} else {
			held += tr.Qty
		}
	}
	return held, sold
}

// Pago pelo Mercado Pago, a baixa de um jogo sai e a do outro falha: desde a G679 (#291)
// o pedido espera a baixa (500 e a marca, o aviso volta), e a linha que saiu guarda a venda.
func TestWebhookSaleFailsMidOrderWaits(t *testing.T) {
	f := checkoutServer(t)
	id, dir, other, _ := twoGameOrder(t, f)
	f.gw.payments[777] = mercadopago.Payment{ID: 777, Status: "approved", ExternalReference: id, AmountBRL: 260, Method: "pix"}
	readOnly(t, dir)

	for i := range 2 {
		if rec := f.webhook(t, "777", testWebhookSecret); rec.Code != http.StatusInternalServerError {
			t.Fatalf("aviso %d: %d %s", i, rec.Code, rec.Body)
		}
	}
	got, err := f.s.Checkout.Orders.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != orders.StatusPending || !got.PaidAt.IsZero() || got.MP.PaymentID != 777 {
		t.Fatalf("pedido = %s pago em %v pagamento %d", got.Status, got.PaidAt, got.MP.PaymentID)
	}
	if got.StockPending == nil || got.StockPending.PaymentID != 777 || got.StockPending.Tries != 2 {
		t.Fatalf("marca = %+v", got.StockPending)
	}
	if strings.Contains(got.Notes, "falhou") {
		t.Fatalf("aviso = %q", got.Notes)
	}
	if len(got.Lines[0].TradeIDs) != 1 || len(got.Lines[1].TradeIDs) != 0 {
		t.Fatalf("vendas guardadas = %v e %v", got.Lines[0].TradeIDs, got.Lines[1].TradeIDs)
	}
	if sold := f.soldTrades(t); len(sold) != 1 || sold[0].ID != got.Lines[0].TradeIDs[0] {
		t.Fatalf("One Piece vendido = %+v", sold)
	}
	if held, sold := heldIn(t, other); held != 1 || sold != 0 {
		t.Fatalf("outro jogo: sobra %d, vendida %d", held, sold)
	}
}

// Estorno no painel com o ledger de um jogo sem gravar: o outro jogo volta ao estoque,
// e a venda que não voltou fica no pedido com o aviso, para conferir à mão.
func TestRefundKeepsSaleWhoseLedgerFails(t *testing.T) {
	f := checkoutServer(t)
	id, dir, other, _ := twoGameOrder(t, f)
	f.gw.payments[778] = mercadopago.Payment{ID: 778, Status: "approved", ExternalReference: id, AmountBRL: 260, Method: "pix"}
	if rec := f.webhook(t, "778", testWebhookSecret); rec.Code != http.StatusOK {
		t.Fatalf("aviso: %d %s", rec.Code, rec.Body)
	}
	paid, err := f.s.Checkout.Orders.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	if paid.Status != orders.StatusPaid || len(paid.Lines[1].TradeIDs) != 1 {
		t.Fatalf("pago = %s %v", paid.Status, paid.Lines)
	}
	kept := paid.Lines[1].TradeIDs[0]
	readOnly(t, dir)

	if rec := f.do(t, http.MethodPatch, "/api/orders/"+id, map[string]string{"status": "refunded"}, adminHeaders); rec.Code != http.StatusOK {
		t.Fatalf("estorno: %d %s", rec.Code, rec.Body)
	}
	got, err := f.s.Checkout.Orders.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != orders.StatusRefunded || got.StockReturnedAt.IsZero() {
		t.Fatalf("pedido = %s devolvido em %v", got.Status, got.StockReturnedAt)
	}
	if !strings.Contains(got.Notes, "estoque não devolvido em "+kept) {
		t.Fatalf("aviso = %q", got.Notes)
	}
	if len(got.Lines[1].TradeIDs) != 1 || got.Lines[1].TradeIDs[0] != kept || len(got.Lines[1].ReturnedTradeIDs) != 0 {
		t.Fatalf("linha do outro jogo = %v devolvidas %v", got.Lines[1].TradeIDs, got.Lines[1].ReturnedTradeIDs)
	}
	if len(got.Lines[0].TradeIDs) != 0 || len(got.Lines[0].ReturnedTradeIDs) != 1 {
		t.Fatalf("linha One Piece = %v devolvidas %v", got.Lines[0].TradeIDs, got.Lines[0].ReturnedTradeIDs)
	}
	if sold := f.soldTrades(t); len(sold) != 0 {
		t.Fatalf("One Piece ainda vendido = %+v", sold)
	}
	if _, sold := heldIn(t, other); sold != 1 {
		t.Fatalf("outro jogo vendidas = %d", sold)
	}
	if !got.HoldsStock() {
		t.Fatal("o pedido precisa seguir segurando a venda que não voltou")
	}
}

// Pago pelo Mercado Pago, a abertura da embalagem falha: desde a G679 (#291) o pedido
// espera a baixa (500 e a marca), e nenhum produto sai.
func TestWebhookPackOpenFailsWaits(t *testing.T) {
	p := packServer(t, 1)
	broken := filepath.Join(t.TempDir(), "purchases.json")
	if err := os.WriteFile(broken, []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	p.s.purchases = purchases.NewStore(broken, nil)
	if _, err := p.store.Update(p.cases.ID, func(t *trades.Trade) { t.PurchaseID = "compra" }); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	o := p.seed(t, orders.Order{
		ID: "pedido-caixa", Number: 8, Status: orders.StatusPending, CreatedAt: now, ExpiresAt: now.Add(time.Hour),
		Buyer:  orders.Buyer{Name: "Ana Exemplo"},
		Lines:  []orders.Line{{SKU: linkBoxSKU, Game: "onepiece", Kind: "sealed", Name: "Box OP18", Qty: 2, UnitBRL: 700}},
		Totals: orders.Totals{ItemsBRL: 1400, TotalBRL: 1400},
	})
	p.gw.payments[779] = mercadopago.Payment{ID: 779, Status: "approved", ExternalReference: o.ID, AmountBRL: 1400, Method: "pix"}

	if rec := p.webhook(t, "779", testWebhookSecret); rec.Code != http.StatusInternalServerError {
		t.Fatalf("aviso: %d %s", rec.Code, rec.Body)
	}
	got, err := p.s.Checkout.Orders.Get(o.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != orders.StatusPending || !got.PaidAt.IsZero() || strings.Contains(got.Notes, "falhou") {
		t.Fatalf("pedido = %s pago em %v %q", got.Status, got.PaidAt, got.Notes)
	}
	if got.StockPending == nil || got.StockPending.PaymentID != 779 || got.StockPending.Tries != 1 {
		t.Fatalf("marca = %+v", got.StockPending)
	}
	if got.HoldsStock() {
		t.Fatalf("nenhuma venda guardada: %v", got.Lines[0].TradeIDs)
	}
	if sold := p.soldTrades(t); len(sold) != 0 {
		t.Fatalf("vendido = %+v", sold)
	}
}
