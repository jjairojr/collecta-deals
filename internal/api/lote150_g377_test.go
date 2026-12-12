package api

import (
	"context"
	"slices"
	"sync"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// slowPixCancel segura o cancelamento no Mercado Pago até o teste soltar.
type slowPixCancel struct {
	*pixCancelFake
	hold chan struct{}
}

func (g slowPixCancel) CancelPayment(ctx context.Context, id int64) error {
	<-g.hold
	return g.pixCancelFake.CancelPayment(ctx, id)
}

// O aviso do Mercado Pago que troca pedidos do mesmo comprador (lote 117) responde sem
// esperar o cancelamento do Pix deles no Mercado Pago (metade do G377). O Pix é cancelado
// depois, igual.
func TestWebhookDoesNotWaitForPixCancel(t *testing.T) {
	d := newCardDesk(t)
	px := &pixCancelFake{cardGatewayFake: d.gw}
	hold := make(chan struct{})
	var release sync.Once
	t.Cleanup(func() { release.Do(func() { close(hold) }) })
	d.f.s.Checkout.Gateway = slowPixCancel{pixCancelFake: px, hold: hold}
	openUnanswered(t, d, "approved")
	old := keptStatus(t, d, d.id)
	pix := keptStatus(t, d, sameBuyer(t, d, "pix"))
	d.put(qr(pix, 5009))
	d.index()

	var charge mercadopago.Payment
	d.gw.mu.Lock()
	for _, p := range d.gw.payments {
		if p.ExternalReference == old.ID && p.SiteKey == old.MP.SiteCardOpen.Key {
			charge = p
		}
	}
	d.gw.mu.Unlock()
	if charge.ID == 0 {
		t.Fatal("cobrança não achada")
	}
	charge.Status = "approved"
	done := make(chan error, 1)
	go func() { done <- d.f.s.applyPayment(context.Background(), charge) }()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(2 * time.Second):
		release.Do(func() { close(hold) })
		<-done
		t.Fatal("o aviso esperou o Mercado Pago cancelar o Pix")
	}
	wantKept(t, d, pix.ID, "novo no Pix", orders.StatusCancelled)
	wantKept(t, d, old.ID, "antigo", orders.StatusPaid)

	release.Do(func() { close(hold) })
	d.f.s.pixCancels.Wait()
	if got := px.tried(); !slices.Equal(got, []int64{5009}) {
		t.Fatalf("cancelados %v", got)
	}
	if s := paymentStatus(d, 5009); s != "cancelled" {
		t.Fatalf("Pix no Mercado Pago: %s", s)
	}
}
