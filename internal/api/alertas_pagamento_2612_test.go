package api

// Alertas do pagamento 26/12 (G84, G1295, G1296, G1297, G1298). O que dá errado depois do
// pagamento vai para o log e para o ntfy da loja, uma vez por pedido e por pagamento, mesmo
// com o Mercado Pago reenviando o aviso. Nada muda para o cliente: status, valor e estoque
// ficam como antes. O ntfy é o transporte falso do D-COB 4: nada sai para a rede.

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/orders"
	"opdeals/internal/trades"
)

func alertServer(t *testing.T, split bool) (*checkoutFixture, *dcobNtfy) {
	t.Helper()
	n := dcobFakeNtfy(t, nil)
	f := checkoutServer(t)
	if split {
		f = splitFiles(t, f)
	}
	f.s.PostSale.NtfyTopic = dcobTopic
	return f, n
}

// titled espera os avisos com o título e confere que são exatamente want, dando tempo para
// um aviso a mais aparecer.
func (n *dcobNtfy) titled(t *testing.T, title string, want int) []dcobNtfyCall {
	t.Helper()
	pick := func() []dcobNtfyCall {
		calls, other := n.snapshot()
		if len(other) > 0 {
			t.Fatalf("aviso para fora do ntfy: %v", other)
		}
		var out []dcobNtfyCall
		for _, c := range calls {
			if c.title == title {
				out = append(out, c)
			}
		}
		return out
	}
	deadline := time.Now().Add(3 * time.Second)
	for len(pick()) < want && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	time.Sleep(150 * time.Millisecond)
	got := pick()
	if len(got) != want {
		t.Fatalf("avisos %q = %d, esperado %d: %+v", title, len(got), want, got)
	}
	return got
}

// alertNoBuyerData: o comprador de validOrderBody não aparece no alerta nem no log.
func alertNoBuyerData(t *testing.T, where, text string) {
	t.Helper()
	for _, part := range []string{"Ana", "Souza", "ana@", "example.com", "99999", "8888", "529.982", "52998224725", "R$"} {
		if strings.Contains(text, part) {
			t.Errorf("%s tem dado do comprador ou valor (%q): %s", where, part, text)
		}
	}
}

// G84: segundo pagamento aprovado no pedido já pago. A nota e o alerta saem uma vez só,
// mesmo com o aviso reenviado três vezes. O pedido continua pago com o primeiro pagamento.
func TestAlertaG84DuplicatePaymentOnce(t *testing.T) {
	f, n := alertServer(t, false)
	o := f.createOrder(t)
	f.put(o, 1, "approved")
	f.notice(t, 1, http.StatusOK)
	sold := unitsSold(t, f.store)
	f.put(o, 2, "approved")
	log := captureStdout(t, func() {
		for i := 0; i < 3; i++ {
			f.notice(t, 2, http.StatusOK)
		}
	})
	got := f.order(t, o.ID)
	if c := strings.Count(got.Notes, "pagamento duplicado 2"); c != 1 {
		t.Fatalf("nota repetida %d vezes: %q", c, got.Notes)
	}
	if got.Status != orders.StatusPaid || got.MP.PaymentID != 1 || unitsSold(t, f.store) != sold {
		t.Fatalf("o pedido mudou: %s, pagamento %d", got.Status, got.MP.PaymentID)
	}
	calls := n.titled(t, "Pagamento duplicado", 1)
	if !strings.Contains(calls[0].body, fmt.Sprintf("Pedido #%d:", o.Number)) || !strings.Contains(calls[0].body, "pagamento 2 ") {
		t.Fatalf("alerta = %q", calls[0].body)
	}
	if c := strings.Count(log, "alerta: Pagamento duplicado"); c != 1 {
		t.Fatalf("linhas de log do alerta = %d:\n%s", c, log)
	}
	alertNoBuyerData(t, "alerta", calls[0].body)
	alertNoBuyerData(t, "log", log)
}

// G84 com a baixa esperando: o pagamento a mais também avisa, uma vez.
func TestAlertaG84DuplicateWhileStockPending(t *testing.T) {
	f, n := alertServer(t, true)
	o := f.createOrder(t)
	f.put(o, 1, "approved")
	jam(t, folderOf(f.store), 0o500)
	f.notice(t, 1, http.StatusInternalServerError)
	f.put(o, 2, "approved")
	f.notice(t, 2, http.StatusOK)
	f.notice(t, 2, http.StatusOK)
	got := f.wantWaiting(t, o.ID, 1)
	if c := strings.Count(got.Notes, "pagamento duplicado 2"); c != 1 {
		t.Fatalf("nota repetida %d vezes: %q", c, got.Notes)
	}
	n.titled(t, "Pagamento duplicado", 1)
	n.titled(t, "Baixa no estoque travada", 0)
}

// G1296 e G1295: o pedido pago que vira oversold avisa uma vez. Depois, outro pagamento
// aprovado no pedido em conferência e no pedido estornado ganha nota e alerta, uma vez cada.
func TestAlertaG1296OversoldAndG1295ExtraPayment(t *testing.T) {
	f, n := alertServer(t, false)
	o := f.createOrder(t)
	if _, err := f.store.Sell(f.newer.ID, trades.Sale{Qty: 2, SellPrice: 400, SellCurrency: "BRL", Buyer: "balcão"}); err != nil {
		t.Fatal(err)
	}
	f.put(o, 9, "approved")
	f.notice(t, 9, http.StatusOK)
	f.notice(t, 9, http.StatusOK)
	if got := f.order(t, o.ID); got.Status != orders.StatusOversold {
		t.Fatalf("pedido = %s", got.Status)
	}
	over := n.titled(t, "Pedido pago sem estoque", 1)
	if !strings.Contains(over[0].body, fmt.Sprintf("Pedido #%d:", o.Number)) || !strings.Contains(over[0].body, "pagamento 9)") {
		t.Fatalf("alerta = %q", over[0].body)
	}
	alertNoBuyerData(t, "alerta", over[0].body)

	f.put(o, 10, "approved")
	f.notice(t, 10, http.StatusOK)
	f.notice(t, 10, http.StatusOK)
	got := f.order(t, o.ID)
	if got.Status != orders.StatusOversold || got.MP.PaymentID != 9 || strings.Count(got.Notes, "pagamento duplicado 10") != 1 {
		t.Fatalf("pedido = %s, pagamento %d, notas %q", got.Status, got.MP.PaymentID, got.Notes)
	}
	n.titled(t, "Pagamento duplicado", 1)

	// Estornado o pagamento do pedido, um terceiro aprovado ainda avisa.
	f.put(o, 9, "refunded")
	f.notice(t, 9, http.StatusOK)
	f.put(o, 11, "approved")
	f.notice(t, 11, http.StatusOK)
	f.notice(t, 11, http.StatusOK)
	got = f.order(t, o.ID)
	if got.Status != orders.StatusRefunded || strings.Count(got.Notes, "pagamento duplicado 11") != 1 {
		t.Fatalf("pedido = %s, notas %q", got.Status, got.Notes)
	}
	dups := n.titled(t, "Pagamento duplicado", 2)
	if !strings.Contains(dups[1].body, "pagamento 11 ") {
		t.Fatalf("alerta = %q", dups[1].body)
	}
	n.titled(t, "Pedido pago sem estoque", 1)
}

// G1296: a baixa que falha avisa na 5ª tentativa, e só nela. Ao voltar, o pedido fica pago.
func TestAlertaG1296StockPendingFifthTry(t *testing.T) {
	f, n := alertServer(t, true)
	o := f.createOrder(t)
	f.put(o, 1, "approved")
	fix := jam(t, folderOf(f.store), 0o500)
	for i := 0; i < 4; i++ {
		f.notice(t, 1, http.StatusInternalServerError)
	}
	n.titled(t, "Baixa no estoque travada", 0)
	var log string
	log = captureStdout(t, func() {
		for i := 0; i < 3; i++ {
			f.notice(t, 1, http.StatusInternalServerError)
		}
	})
	if got := f.wantWaiting(t, o.ID, 1); got.StockPending.Tries != 7 {
		t.Fatalf("tentativas = %d", got.StockPending.Tries)
	}
	calls := n.titled(t, "Baixa no estoque travada", 1)
	if !strings.Contains(calls[0].body, fmt.Sprintf("Pedido #%d:", o.Number)) || !strings.Contains(calls[0].body, "falhou 5 vezes") {
		t.Fatalf("alerta = %q", calls[0].body)
	}
	if c := strings.Count(log, "alerta: Baixa no estoque travada"); c != 1 {
		t.Fatalf("linhas de log do alerta = %d:\n%s", c, log)
	}
	alertNoBuyerData(t, "alerta", calls[0].body)
	fix()
	f.notice(t, 1, http.StatusOK)
	f.wantPaid(t, o.ID, 2)
	n.titled(t, "Baixa no estoque travada", 1)
	n.titled(t, "Pedido pago sem estoque", 0)
}

// G1297: o estorno que não devolve a unidade ao estoque vai ao log e ao ntfy, uma vez,
// mesmo com o estorno reenviado. A nota do pedido segue como antes.
func TestAlertaG1297StockNotReturned(t *testing.T) {
	f, n := alertServer(t, true)
	o := f.createOrder(t)
	f.put(o, 1, "approved")
	f.notice(t, 1, http.StatusOK)
	f.wantPaid(t, o.ID, 2)
	jam(t, folderOf(f.store), 0o500)
	f.put(o, 1, "refunded")
	log := captureStdout(t, func() {
		for i := 0; i < 3; i++ {
			f.notice(t, 1, http.StatusOK)
		}
	})
	got := f.order(t, o.ID)
	if got.Status != orders.StatusRefunded || !strings.Contains(got.Notes, "estoque não devolvido em") {
		t.Fatalf("pedido = %s, notas %q", got.Status, got.Notes)
	}
	calls := n.titled(t, "Estoque não devolvido", 1)
	if !strings.Contains(calls[0].body, fmt.Sprintf("Pedido #%d:", o.Number)) {
		t.Fatalf("alerta = %q", calls[0].body)
	}
	if c := strings.Count(log, fmt.Sprintf("pedido #%d: estoque não devolvido em", o.Number)); c != 1 {
		t.Fatalf("linhas de log = %d:\n%s", c, log)
	}
	alertNoBuyerData(t, "alerta", calls[0].body)
	alertNoBuyerData(t, "log", log)
}

// G1298: aviso de pagamento sem pedido tem linha própria no log, e a resposta segue 200.
func TestAlertaG1298NoticeWithoutOrder(t *testing.T) {
	f, n := alertServer(t, false)
	o := f.createOrder(t)
	stranger := o
	stranger.ID = "pedido-que-nao-existe"
	f.put(stranger, 77, "approved")
	log := captureStdout(t, func() { f.notice(t, 77, http.StatusOK) })
	if !strings.Contains(log, `aviso do pagamento 77 approved: nenhum pedido com a referência "pedido-que-nao-existe"`) {
		t.Fatalf("log = %s", log)
	}
	if got := f.order(t, o.ID); got.Status != orders.StatusPending || len(got.MP.Attempts) != 0 {
		t.Fatalf("o outro pedido mudou: %s", got.Status)
	}
	calls, _ := n.snapshot()
	if len(calls) != 0 {
		t.Fatalf("aviso sem pedido mandou ntfy: %+v", calls)
	}
}
