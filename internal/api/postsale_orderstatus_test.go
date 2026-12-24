package api

import (
	"encoding/json"
	"testing"
	"time"

	"opdeals/internal/conversations"
	"opdeals/internal/orders"
)

// G1016: o status que a IA do pós-venda lê diz até quando o cliente pode
// adicionar ao pedido, no horário de São Paulo, e se a janela ainda está aberta.
// Relógio fixo; só dado fictício. Nenhum texto ao cliente muda aqui.
func TestOrderStatusAddWindow(t *testing.T) {
	// 02:30 UTC do dia 2 é 23:30 do dia 1 em São Paulo: a data vira na conversão.
	ends := time.Date(2026, 11, 2, 2, 30, 0, 0, time.UTC)
	cases := []struct {
		name  string
		ends  time.Time
		now   time.Time
		until string
		open  bool
	}{
		{"janela aberta", ends, time.Date(2026, 10, 31, 14, 0, 0, 0, saoPaulo), "01/11 23:30", true},
		{"um minuto antes de fechar", ends, ends.Add(-time.Minute), "01/11 23:30", true},
		{"no minuto em que fecha", ends, ends, "01/11 23:30", false},
		{"janela fechada", ends, ends.Add(time.Hour), "01/11 23:30", false},
		{"sem janela", time.Time{}, time.Date(2026, 10, 31, 14, 0, 0, 0, saoPaulo), "", false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f := postSaleServer(t)
			f.now = c.now
			o := f.paidOrder(t, true)
			conv, _, err := f.s.PostSale.Conversations.Create(func([]conversations.Conversation) (conversations.Conversation, bool) {
				return conversations.Conversation{OrderID: o.ID, OrderNumber: o.Number, Phone: "5511999990000", State: conversations.StateActive, WindowEndsAt: c.ends}, true
			})
			if err != nil {
				t.Fatal(err)
			}

			body, err := (&convTools{s: f.s, conv: conv, order: o}).OrderStatus()
			if err != nil {
				t.Fatal(err)
			}
			var raw map[string]any
			if err := json.Unmarshal([]byte(body), &raw); err != nil {
				t.Fatal(err)
			}
			var view orderStatusView
			if err := json.Unmarshal([]byte(body), &view); err != nil {
				t.Fatal(err)
			}
			if view.PodeAdicionar != c.until {
				t.Fatalf("pode_adicionar_ate = %q, quero %q: %s", view.PodeAdicionar, c.until, body)
			}
			if _, has := raw["pode_adicionar_ate"]; has != (c.until != "") {
				t.Fatalf("pode_adicionar_ate presente = %v, quero %v: %s", has, c.until != "", body)
			}
			if open, ok := raw["janela_aberta"].(bool); !ok || open != c.open {
				t.Fatalf("janela_aberta = %v, quero %v: %s", raw["janela_aberta"], c.open, body)
			}
			if view.Numero != o.Number || view.Status != orders.StatusPaid || len(view.Itens) != 1 {
				t.Fatalf("pedido no status = %+v", view)
			}
		})
	}
}

// A data não depende do fuso da máquina: o servidor no ar roda em UTC.
func TestOrderStatusAddWindowIgnoresMachineZone(t *testing.T) {
	prev := time.Local
	time.Local = time.FixedZone("Longe", 9*60*60)
	t.Cleanup(func() { time.Local = prev })

	f := postSaleServer(t)
	o := f.paidOrder(t, true)
	ends := time.Date(2026, 11, 2, 2, 30, 0, 0, time.Local)
	conv, _, err := f.s.PostSale.Conversations.Create(func([]conversations.Conversation) (conversations.Conversation, bool) {
		return conversations.Conversation{OrderID: o.ID, OrderNumber: o.Number, Phone: "5511999990000", State: conversations.StateActive, WindowEndsAt: ends}, true
	})
	if err != nil {
		t.Fatal(err)
	}
	body, err := (&convTools{s: f.s, conv: conv, order: o}).OrderStatus()
	if err != nil {
		t.Fatal(err)
	}
	var view orderStatusView
	if err := json.Unmarshal([]byte(body), &view); err != nil {
		t.Fatal(err)
	}
	// 02:30 em UTC+9 é 17:30 UTC do dia 1, 14:30 em São Paulo.
	if view.PodeAdicionar != "01/11 14:30" {
		t.Fatalf("pode_adicionar_ate = %q, quero 01/11 14:30", view.PodeAdicionar)
	}
}
