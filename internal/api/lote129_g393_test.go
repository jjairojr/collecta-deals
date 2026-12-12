package api

// Lote 129, G393: o aviso do Mercado Pago responde 500 quando o pagamento não
// grava, e a baixa reaproveita as vendas já gravadas. O primeiro teste é o da
// rodada do Dash de 11/12 à noite: falhava na main b1fba28.

import (
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"opdeals/internal/logx"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/trades"
)

// G393: o aviso responde 500 quando não consegue gravar o pagamento, para o
// Mercado Pago mandar de novo, e a nova entrega reaproveita as vendas que a
// primeira já gravou no estoque, sem contar as próprias cartas como vendidas.
func TestRodadaAvisoQueFalhaAoGravarResponde500(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root grava em pasta sem permissão")
	}
	f := checkoutServer(t)
	odir := t.TempDir()
	f.s.Checkout.Orders = orders.NewStore(filepath.Join(odir, "orders.json"), logx.New(io.Discard))
	o := f.createOrder(t)
	f.gw.payments[9001] = mercadopago.Payment{ID: 9001, Status: "approved", ExternalReference: o.ID, AmountBRL: o.Totals.TotalBRL, Method: "pix", Type: "bank_transfer"}

	// O disco do arquivo de pedidos falha na gravação (cheio, volume fora, permissão).
	if err := os.Chmod(odir, 0o555); err != nil {
		t.Fatal(err)
	}
	rec := f.webhook(t, "9001", testWebhookSecret)
	sold := len(f.soldTrades(t))
	cur, _ := f.s.Checkout.Orders.Get(o.ID)
	if err := os.Chmod(odir, 0o755); err != nil {
		t.Fatal(err)
	}
	t.Logf("1ª entrega: HTTP %d; pedido %s; vendas gravadas no estoque: %d", rec.Code, cur.Status, sold)
	if rec.Code != http.StatusInternalServerError {
		t.Errorf("aviso respondeu %d sem gravar o pagamento; quero 500 para o Mercado Pago mandar de novo", rec.Code)
	}

	// O Mercado Pago manda de novo, já com o disco bom.
	rec = f.webhook(t, "9001", testWebhookSecret)
	cur, _ = f.s.Checkout.Orders.Get(o.ID)
	soldNow := f.soldTrades(t)
	units := 0
	for _, tr := range soldNow {
		units += tr.Qty
	}
	t.Logf("2ª entrega: HTTP %d; pedido %s; unidades vendidas %d; notas %q", rec.Code, cur.Status, units, cur.Notes)
	if rec.Code != http.StatusOK {
		t.Errorf("2ª entrega respondeu %d", rec.Code)
	}
	if cur.Status != orders.StatusPaid {
		t.Errorf("pedido pago terminou %s depois da nova entrega", cur.Status)
	}
	if units != 2 {
		t.Errorf("unidades vendidas no estoque = %d, quero 2 (as do pedido, sem vender de novo)", units)
	}
	if strings.Contains(cur.Notes, "sem estoque") {
		t.Errorf("nota de sem estoque no pedido que só reenviou o aviso: %q", cur.Notes)
	}

	// Uma terceira entrega não muda nada.
	f.webhook(t, "9001", testWebhookSecret)
	units = 0
	for _, tr := range f.soldTrades(t) {
		units += tr.Qty
	}
	if units != 2 {
		t.Errorf("3ª entrega mudou o estoque: %d unidades vendidas", units)
	}
}

// G393, o outro lado: a baixa reaproveita só as vendas daquele pedido, nunca a
// de outro pedido do site com as mesmas cartas.
func TestBaixaNaoReaproveitaVendaDeOutroPedido(t *testing.T) {
	f := checkoutServer(t)
	a := f.createOrder(t)
	other, err := f.store.Sell(f.older.ID, trades.Sale{Qty: 1, SellPrice: 250, SellCurrency: "BRL", SellDate: "2026-12-11", Buyer: a.Buyer.Name + " — Site #99", Channel: trades.ChannelSite})
	if err != nil {
		t.Fatal(err)
	}
	cur, _ := f.s.Checkout.Orders.Get(a.ID)
	if err := f.s.adoptRecordedSales(&cur); err != nil {
		t.Fatal(err)
	}
	for _, l := range cur.Lines {
		if slices.Contains(l.TradeIDs, other.ID) {
			t.Fatalf("venda %s do pedido #99 entrou no pedido #%d", other.ID, cur.Number)
		}
	}
}
