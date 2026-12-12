package api

import (
	"context"
	"errors"
	"net/http"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// Lote 143 (G445): o Pix do site recusado ou cancelado antes do prazo não segura o item.
// O pedido com Pix no site não mostra a página do Mercado Pago, então a reserva só
// prendia a unidade até o prazo, longe da vitrine.

// refusingPix cria o Pix do site já com a resposta dada (por exemplo, recusado).
type refusingPix struct {
	*pixGatewayFake
	status, detail string
}

func (g refusingPix) CreatePixPayment(ctx context.Context, in mercadopago.PixPaymentInput) (mercadopago.PixPayment, error) {
	out, err := g.pixGatewayFake.CreatePixPayment(ctx, in)
	if err != nil {
		return out, err
	}
	out.Status, out.StatusDetail = g.status, g.detail
	g.set(out.Payment)
	return out, nil
}

func wantReleased(t *testing.T, f *checkoutFixture, id, name string) {
	t.Helper()
	o, held := heldOrder(t, f, id)
	if o.Status != orders.StatusFailed || held || o.MP.HeldAfterRefusal {
		t.Fatalf("%s: %s, reservado %v", name, o.Status, held)
	}
	pub, raw := f.public(t, id)
	if pub.InitPoint != "" || pub.Pix == nil || pub.Pix.Code != "" || pub.ReplacedBy != 0 {
		t.Fatalf("%s: página = %s", name, raw)
	}
	if code := otherTakes(t, f); code != http.StatusOK {
		t.Fatalf("%s: o item não voltou à vitrine: %d", name, code)
	}
}

func TestSitePixRefusedAtCreationReleases(t *testing.T) {
	f, gw := pixServer(t, true)
	f.s.Checkout.Gateway = refusingPix{pixGatewayFake: gw, status: "rejected", detail: "rejected_by_bank"}
	id := createCardOrder(t, f, pixOrderBody()).ID
	wantReleased(t, f, id, "Pix recusado na criação")
}

func TestSitePixCancelledBeforeTheDeadlineReleases(t *testing.T) {
	for _, c := range []struct{ status, detail string }{
		{"cancelled", "by_collector"},
		{"cancelled", ""},
		{"rejected", "rejected_by_bank"},
	} {
		t.Run(c.status+"/"+c.detail, func(t *testing.T) {
			f, gw := pixServer(t, true)
			id := createCardOrder(t, f, pixOrderBody()).ID
			if code := otherTakes(t, f); code != http.StatusConflict {
				t.Fatalf("Pix aberto não segurou: %d", code)
			}
			gw.move(testPixID, c.status, c.detail)
			f.notify(t, testPixID)
			wantReleased(t, f, id, "Pix "+c.status)
		})
	}
}

// Igual a hoje: Pix criado segura até o pagamento, e o pago vende.
func TestSitePixCreatedAndPaidKeepsToday(t *testing.T) {
	f, gw := pixServer(t, true)
	id := createCardOrder(t, f, pixOrderBody()).ID
	if code := otherTakes(t, f); code != http.StatusConflict {
		t.Fatalf("Pix aberto não segurou: %d", code)
	}
	gw.move(testPixID, "approved", "accredited")
	f.notify(t, testPixID)
	o, held := heldOrder(t, f, id)
	sold := 0
	for _, tr := range f.soldTrades(t) {
		sold += tr.Qty
	}
	if o.Status != orders.StatusPaid || held || sold != 2 {
		t.Fatalf("pago: %s, reservado %v, vendidos %d", o.Status, held, sold)
	}
}

// Igual a hoje: o Pix vencido segue o caminho do prazo, não o da recusa.
func TestSitePixExpiredKeepsToday(t *testing.T) {
	f, gw := pixServer(t, true)
	id := createCardOrder(t, f, pixOrderBody()).ID
	gw.move(testPixID, "cancelled", "expired")
	f.notify(t, testPixID)
	if o := f.order(t, id); o.Status != orders.StatusPending || o.MP.HeldAfterRefusal {
		t.Fatalf("aviso de vencido antes do prazo: %s, segurado %v", o.Status, o.MP.HeldAfterRefusal)
	}
	f.expire(t, id)
	if o := f.order(t, id); orders.EffectiveStatus(o, time.Now()) != orders.StatusExpired {
		t.Fatalf("vencido = %s", orders.EffectiveStatus(o, time.Now()))
	}
}

// Igual a hoje: Pix pedido no site sem o Pix criado (falha na criação) segue pela página
// do Mercado Pago, com a reserva; a recusa lá segura, como no lote 116.
func TestSitePixCreationErrorKeepsThePageAndTheHold(t *testing.T) {
	f, gw := pixServer(t, true)
	gw.err = errors.New("mercadopago pix: HTTP 500")
	out := createCardOrder(t, f, pixOrderBody())
	if out.InitPoint != "https://mp.test/"+out.ID {
		t.Fatalf("sem a página do Mercado Pago: %+v", out)
	}
	if code := otherTakes(t, f); code != http.StatusConflict {
		t.Fatalf("pedido com a página aberta soltou a reserva: %d", code)
	}
	pageRefusal(t, f, out.ID, 501)
	if o, held := heldOrder(t, f, out.ID); o.Status != orders.StatusFailed || !held {
		t.Fatalf("recusa na página: %s, reservado %v", o.Status, held)
	}
	if code := otherTakes(t, f); code != http.StatusConflict {
		t.Fatalf("recusa na página soltou a reserva: %d", code)
	}
}

// Igual a hoje: com o Pix do site no pedido, recusa de outro pagamento sem a chave do site
// (página do Mercado Pago) continua segurando.
func TestOtherRefusalOnSitePixOrderStillHolds(t *testing.T) {
	f, _ := pixServer(t, true)
	id := createCardOrder(t, f, pixOrderBody()).ID
	pageRefusal(t, f, id, 501)
	if o, held := heldOrder(t, f, id); o.Status != orders.StatusFailed || !held {
		t.Fatalf("recusa de outro pagamento: %s, reservado %v", o.Status, held)
	}
}
