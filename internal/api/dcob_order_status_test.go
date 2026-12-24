package api

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"opdeals/internal/orders"
)

// D-COB: status_pedido é o que a IA do pós-venda lê antes de responder ao cliente.
// Só existe no transporte "cloud" (Brain no servidor); no OpenBot o atendente não
// chama esta ferramenta. Os testes prendem o que ela devolve hoje: o status
// efetivo (Pix vencido aparece como vencido) e o código de rastreio.

func (f *postSaleFixture) dcobStatusTool(t *testing.T) (*convTools, orders.Order) {
	t.Helper()
	o := f.paidOrder(t, true)
	f.s.postSaleTick(context.Background())
	return &convTools{s: f.s, conv: f.only(t), order: o}, o
}

func dcobOrderStatus(t *testing.T, tools *convTools) map[string]any {
	t.Helper()
	raw, err := tools.OrderStatus()
	if err != nil {
		t.Fatal(err)
	}
	var out map[string]any
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		t.Fatalf("json %q: %v", raw, err)
	}
	return out
}

func TestDCOBOrderStatusTellsEffectiveStatus(t *testing.T) {
	cases := []struct {
		name    string
		expires time.Duration
		want    orders.Status
	}{
		{"Pix vencido há 1 min", -time.Minute, orders.StatusExpired},
		{"Pix vence daqui a 1 min", time.Minute, orders.StatusPending},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := postSaleServer(t)
			tools, o := f.dcobStatusTool(t)
			if _, err := f.s.Checkout.Orders.Update(o.ID, func(o *orders.Order) {
				o.Status = orders.StatusPending
				o.ExpiresAt = f.now.Add(tc.expires)
			}); err != nil {
				t.Fatal(err)
			}
			got := dcobOrderStatus(t, tools)
			if got["status"] != string(tc.want) || got["numero"] != float64(o.Number) {
				t.Fatalf("status %v numero %v, quero %s #%d", got["status"], got["numero"], tc.want, o.Number)
			}
			if _, ok := got["rastreio"]; ok {
				t.Fatalf("rastreio sem envio: %+v", got)
			}
		})
	}
}

func TestDCOBOrderStatusTellsTrackingFromCurrentOrder(t *testing.T) {
	f := postSaleServer(t)
	tools, o := f.dcobStatusTool(t)
	if got := dcobOrderStatus(t, tools); got["status"] != string(orders.StatusPaid) {
		t.Fatalf("antes do envio: %+v", got)
	} else if _, ok := got["rastreio"]; ok {
		t.Fatalf("rastreio antes do envio: %+v", got)
	}
	// tools.order guarda o pedido antigo: a ferramenta tem que reler o pedido.
	if _, err := f.s.Checkout.Orders.Update(o.ID, func(o *orders.Order) {
		o.Status = orders.StatusShipped
		o.ShippedAt = f.now.Add(-time.Hour)
		o.TrackingCode = "QA000000000BR"
		o.Shipping.Company = "Correios"
		o.Shipping.ServiceName = "PAC"
	}); err != nil {
		t.Fatal(err)
	}
	got := dcobOrderStatus(t, tools)
	if got["status"] != string(orders.StatusShipped) || got["rastreio"] != "QA000000000BR" || got["frete"] != "Correios PAC" {
		t.Fatalf("depois do envio: %+v", got)
	}
}
