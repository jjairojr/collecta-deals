package api

import (
	"context"
	"strings"
	"testing"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// otherNumberGateway responde a leitura de 5001 com outro número, da mesma referência.
type otherNumberGateway struct {
	*pixReadGateway
}

func (g otherNumberGateway) GetPayment(ctx context.Context, id int64) (mercadopago.Payment, error) {
	pay, err := g.pixReadGateway.GetPayment(ctx, id)
	pay.ID = id + 7
	return pay, err
}

// G1327: o JÁ PAGUEI com ?payment_id=n só dá baixa quando a resposta é do pagamento n.
func TestG1327AlreadyPaidChecksThePaymentNumber(t *testing.T) {
	f, gw, id := pixReadServer(t)
	gw.move(testPixID, "approved", "accredited")
	f.s.Checkout.Gateway = otherNumberGateway{gw}
	log := captureStdout(t, func() {
		if pub := f.alreadyPaid(t, id); pub.Status == orders.StatusPaid {
			t.Fatalf("baixa com a resposta de outro número: %s", pub.Status)
		}
	})
	if o := f.order(t, id); o.Status != orders.StatusPending || o.MP.PaymentID == testPixID+7 || f.sold(t) != 0 {
		t.Fatalf("pedido %s, pagamento %d, vendidos %d", o.Status, o.MP.PaymentID, f.sold(t))
	}
	if !strings.Contains(log, "consulta com payment_id 5001: resposta de outro pagamento") {
		t.Fatalf("log = %q", log)
	}
	// Com a resposta certa, o mesmo toque dá a baixa, uma vez.
	f.s.Checkout.Gateway = gw
	if pub := f.alreadyPaid(t, id); pub.Status != orders.StatusPaid {
		t.Fatalf("depois: %s", pub.Status)
	}
	wantPaidOnce(t, f, id)
}
