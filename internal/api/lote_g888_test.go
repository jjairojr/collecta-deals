package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"opdeals/internal/kits"
	"opdeals/internal/orders"
)

// G888: o ID do pedido abre /pedido/<id> (nome, itens, rastreio, pagamento) e não vai ao
// log. Cada caminho que logava o ID agora loga o número (#N).
func wantNoOrderID(t *testing.T, out, id string, number int, want string) {
	t.Helper()
	if id == "" || !strings.Contains(out, want) {
		t.Fatalf("log = %q; quero %q", out, want)
	}
	if strings.Contains(out, id) {
		t.Errorf("log tem o ID do pedido: %q", out)
	}
	if !strings.Contains(out, fmt.Sprintf("#%d", number)) {
		t.Errorf("log sem o número #%d: %q", number, out)
	}
}

func TestG888WebhookLogsOrderNumber(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	f.gw.payments[7] = cardPayment(7, o.ID, "rejected", "cc_rejected_other_reason", 1)
	var rec *http.Response
	out := captureStdout(t, func() { rec = f.webhook(t, "7", testWebhookSecret).Result() })
	if rec.StatusCode != http.StatusOK {
		t.Fatalf("webhook = %d", rec.StatusCode)
	}
	wantNoOrderID(t, out, o.ID, o.Number, fmt.Sprintf("webhook payment 7 rejected (cc_rejected_other_reason) → order #%d\n", o.Number))
}

func TestG888OpenCardWriteErrorLogsOrderNumber(t *testing.T) {
	d := newCardDesk(t)
	o := d.order(t)
	all, err := d.f.s.Checkout.Orders.List()
	if err != nil {
		t.Fatal(err)
	}
	body, err := json.Marshal(all)
	if err != nil {
		t.Fatal(err)
	}
	// O pedido se lê, mas não grava: o .tmp do arquivo é uma pasta.
	path := filepath.Join(t.TempDir(), "orders.json")
	if err := os.WriteFile(path, body, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(path+".tmp", 0o755); err != nil {
		t.Fatal(err)
	}
	d.f.s.Checkout.Orders = orders.NewStore(path, d.f.s.Checkout.Log)
	out := captureStdout(t, func() { d.f.s.changeOpenCard(o.ID, "k", func(*orders.MP) {}) })
	wantNoOrderID(t, out, o.ID, o.Number, fmt.Sprintf("cartão no site pedido #%d: envio em aberto:", o.Number))
}

func TestG888CardStockUnknownLogsOrderNumber(t *testing.T) {
	d := newCardDesk(t)
	d.refuse(t)
	o := d.order(t)
	broken := filepath.Join(t.TempDir(), "kits.json")
	if err := os.WriteFile(broken, []byte("{quebrado"), 0o644); err != nil {
		t.Fatal(err)
	}
	d.f.s.Kits = kits.NewStore(broken)
	d.answers("approved", false)
	var rec *http.Response
	out := captureStdout(t, func() { rec = d.touch(t).Result() })
	if rec.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("resposta = %d", rec.StatusCode)
	}
	wantNoOrderID(t, out, o.ID, o.Number, fmt.Sprintf("cartão no site pedido #%d: estoque não conferido", o.Number))
}

func TestG888TrackingFailureLogsOrderNumber(t *testing.T) {
	for _, permanent := range []bool{true, false} {
		t.Run(fmt.Sprint(permanent), func(t *testing.T) {
			f := openBotServer(t)
			o := f.shippedOrder(t, "BR123")
			var code int
			out := captureStdout(t, func() {
				code = f.agentPost(t, "/api/postsale/agent/outbox/t."+o.ID+".BR123/failed", map[string]any{"error": "x", "permanent": permanent}).Code
			})
			if code != http.StatusOK {
				t.Fatalf("resposta = %d", code)
			}
			wantNoOrderID(t, out, o.ID, o.Number, fmt.Sprintf("rastreio do pedido #%d não entregue (definitivo: %t)\n", o.Number, permanent))
		})
	}
}

// A mensagem de volta à fila logava o ID da conversa: sai, fica o número do pedido.
func TestG888MessageBackToQueueLogsNoConversationID(t *testing.T) {
	f := openBotServer(t)
	c := f.approvedOffer(t)
	items := f.claim(t).Items
	if len(items) != 1 {
		t.Fatalf("fila = %+v", items)
	}
	out := captureStdout(t, func() {
		if rec := f.agentPost(t, "/api/postsale/agent/outbox/"+items[0].ID+"/failed", map[string]any{"error": "x", "permanent": false}); rec.Code != http.StatusOK {
			t.Errorf("resposta = %d %s", rec.Code, rec.Body.String())
		}
	})
	want := fmt.Sprintf("[POSVENDA] pós-venda do pedido #%d de volta à fila\n", c.OrderNumber)
	if out != want {
		t.Fatalf("log = %q; quero %q", out, want)
	}
	if strings.Contains(out, c.ID) || strings.Contains(out, c.OrderID) {
		t.Errorf("log tem ID: %q", out)
	}
}

func TestG888OrderTagWithoutOrder(t *testing.T) {
	f := checkoutServer(t)
	for _, id := range []string{"", "nao-existe"} {
		if got := f.s.orderTag(id); got != "sem número" {
			t.Errorf("orderTag(%q) = %q", id, got)
		}
	}
}
