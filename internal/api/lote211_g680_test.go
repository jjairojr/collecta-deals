package api

import (
	"io"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"opdeals/internal/logx"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// pagoDe é o pagamento aprovado no valor exato do pedido.
func pagoDe(o orders.Order, id int64) mercadopago.Payment {
	return mercadopago.Payment{ID: id, Status: "approved", ExternalReference: o.ID, AmountBRL: o.Totals.TotalBRL, Method: "pix", Type: "bank_transfer"}
}

// Sem segredo configurado, o aviso é recusado mesmo assinado com segredo vazio.
func TestAvisoSemSegredoConfiguradoRecusa(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	f.gw.payments[9001] = pagoDe(o, 9001)
	f.s.Checkout.WebhookSecret = ""
	rec := f.webhook(t, "9001", "")
	cur, _ := f.s.Checkout.Orders.Get(o.ID)
	if rec.Code != http.StatusUnauthorized || cur.Status != orders.StatusPending {
		t.Fatalf("HTTP %d, pedido %s", rec.Code, cur.Status)
	}
}

// Sem a senha do site configurada, ninguém cria pedido.
func TestSiteSemTokenConfiguradoRecusa(t *testing.T) {
	f := checkoutServer(t)
	f.s.Checkout.StorefrontToken = ""
	rec := f.do(t, http.MethodPost, "/api/orders", validOrderBody(1, 25000), nil)
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("HTTP %d: %s", rec.Code, rec.Body.String())
	}
}

// O Mercado Pago não respondeu: sem 200, para ele mandar o aviso de novo.
func TestAvisoComConsultaForaDoArResponde500(t *testing.T) {
	f := checkoutServer(t)
	f.createOrder(t)
	if rec := f.webhook(t, "9001", testWebhookSecret); rec.Code != http.StatusInternalServerError {
		t.Fatalf("HTTP %d", rec.Code)
	}
}

// A página do pedido A com o número do pagamento do pedido B não mexe no pedido B.
func TestPaginaDoPedidoIgnoraPagamentoDeOutro(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	f.gw.payments[9001] = pagoDe(o, 9001)
	f.do(t, http.MethodGet, "/api/orders/outro-pedido?payment_id=9001", nil, storefrontHeaders())
	if cur, _ := f.s.Checkout.Orders.Get(o.ID); cur.Status != orders.StatusPending {
		t.Fatalf("pedido %s", cur.Status)
	}
}

// Diferença de centavos, para mais ou para menos, não vira pago.
func TestPagamentoComCentavosDiferentesNaoViraPago(t *testing.T) {
	for _, d := range []float64{-0.50, -0.02, 0.02, 0.50} {
		f := checkoutServer(t)
		o := f.createOrder(t)
		p := pagoDe(o, 9001)
		p.AmountBRL += d
		f.gw.payments[9001] = p
		f.webhook(t, "9001", testWebhookSecret)
		if cur, _ := f.s.Checkout.Orders.Get(o.ID); cur.Status != orders.StatusFailed {
			t.Errorf("diferença %.2f: pedido %s", d, cur.Status)
		}
	}
}

// O pedido pago sem estoque guarda qual foi o pagamento: é por ele que o dinheiro é achado.
func TestSemEstoqueGuardaONumeroDoPagamento(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	f.s.Checkout.Orders.Transact(o.ID, func(c *orders.Order) error { c.Status = orders.StatusOversold; return nil })
	f.gw.payments[9001] = pagoDe(o, 9001)
	f.webhook(t, "9001", testWebhookSecret)
	if cur, _ := f.s.Checkout.Orders.Get(o.ID); cur.MP.PaymentID != 9001 {
		t.Fatalf("pagamento %d", cur.MP.PaymentID)
	}
}

// O arquivo de estoque não grava e o de pedidos grava: o pedido não pode virar pago sem a
// unidade sair do estoque.
func TestBaixaQueFalhaNaoViraPago(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root grava em pasta sem permissão")
	}
	f := checkoutServer(t)
	f.s.Checkout.Orders = orders.NewStore(filepath.Join(t.TempDir(), "orders.json"), logx.New(io.Discard))
	o := f.createOrder(t)
	f.gw.payments[9001] = pagoDe(o, 9001)
	dir := filepath.Dir(reflect.ValueOf(f.store).Elem().FieldByName("path").String())
	if err := os.Chmod(dir, 0o555); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Chmod(dir, 0o755) })
	f.webhook(t, "9001", testWebhookSecret)
	cur, _ := f.s.Checkout.Orders.Get(o.ID)
	if sold := len(f.soldTrades(t)); sold != 0 {
		t.Fatalf("%d vendas gravadas: o teste precisa do estoque sem gravar", sold)
	}
	if cur.Status == orders.StatusPaid {
		t.Fatal("virou pago sem baixar o estoque")
	}
}
