package api

import (
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"opdeals/internal/logx"
	"opdeals/internal/orders"
)

// G1022: no painel, o estorno devolve as cartas ao estoque e o arquivo de pedidos falha
// ao gravar depois. A nova tentativa (outro código de envio) acha as vendas já
// devolvidas e as conta como devolvidas, sem o aviso falso "estoque não devolvido".
// Só dado fictício.
func TestPanelRefundRetryAfterOrderWriteFails(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("como root a pasta só de leitura ainda grava")
	}
	f := checkoutServer(t)
	dir := filepath.Join(t.TempDir(), "pedidos")
	if err := os.Mkdir(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	f.s.Checkout.Orders = orders.NewStore(filepath.Join(dir, "orders.json"), logx.New(io.Discard))
	now := time.Now()
	o := f.seed(t, orders.Order{
		ID: "pedido-g1022", Number: 7, CreatedAt: now, ExpiresAt: now.Add(time.Hour),
		Buyer:  orders.Buyer{Name: "Bia Exemplo"},
		Lines:  []orders.Line{{SKU: teachSKU, Game: "onepiece", Name: "Teach", Qty: 2, UnitBRL: 250}},
		Totals: orders.Totals{ItemsBRL: 500, TotalBRL: 500},
	})
	if _, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) { x.Status = orders.StatusOversold }); err != nil {
		t.Fatal(err)
	}
	patch := func(status, code string) (int, string) {
		t.Helper()
		h := map[string]string{"X-Admin-Token": "admin", writeCodeHeader: code, writeAttemptHeader: "1"}
		rec := f.do(t, http.MethodPatch, "/api/orders/"+o.ID, map[string]string{"status": status}, h)
		return rec.Code, rec.Body.String()
	}
	held := func() int {
		t.Helper()
		all, err := f.store.List()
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
	if code, body := patch("paid", "22222222-3333-4444-5555-111111111111"); code != http.StatusOK {
		t.Fatalf("pago: %d %s", code, body)
	}
	paid, err := f.s.Checkout.Orders.Get(o.ID)
	if err != nil {
		t.Fatal(err)
	}
	sold := append([]string(nil), paid.Lines[0].TradeIDs...)
	if len(sold) == 0 || held() != 1 {
		t.Fatalf("depois do pago: vendas %v, no estoque %d, quero 1", sold, held())
	}

	if err := os.Chmod(dir, 0o500); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Chmod(dir, 0o755) })
	if code, body := patch("refunded", "22222222-3333-4444-5555-222222222222"); code != http.StatusInternalServerError {
		t.Fatalf("1ª tentativa do estorno: %d %s", code, body)
	}
	if held() != 3 {
		t.Fatalf("depois da falha, no estoque %d, quero 3 (a devolução grava antes do pedido)", held())
	}
	if err := os.Chmod(dir, 0o755); err != nil {
		t.Fatal(err)
	}

	if code, body := patch("refunded", "22222222-3333-4444-5555-333333333333"); code != http.StatusOK {
		t.Fatalf("2ª tentativa do estorno: %d %s", code, body)
	}
	got, err := f.s.Checkout.Orders.Get(o.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != orders.StatusRefunded {
		t.Fatalf("pedido = %s", got.Status)
	}
	if strings.Contains(got.Notes, "estoque não devolvido") {
		t.Fatalf("aviso falso: %q", got.Notes)
	}
	if strings.Count(got.Notes, "já tinha voltado ao estoque") != len(sold) {
		t.Fatalf("falta o registro da devolução anterior: %q", got.Notes)
	}
	l := got.Lines[0]
	if len(l.TradeIDs) != 0 || len(l.ReturnedTradeIDs) != len(sold) {
		t.Fatalf("TradeIDs %v, ReturnedTradeIDs %v, quero nenhum e %v", l.TradeIDs, l.ReturnedTradeIDs, sold)
	}
	if got.HoldsStock() {
		t.Fatal("o pedido estornado ainda segura estoque")
	}
	if held() != 3 {
		t.Fatalf("no estoque %d, quero 3 (nada devolvido duas vezes)", held())
	}
}
