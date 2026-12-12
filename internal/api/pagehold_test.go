package api

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// Lote 116: a recusa na página do Mercado Pago não solta a reserva até o prazo do pedido.
// Lá a pessoa pode tentar de novo sem o site conferir o estoque.

func pageRefusal(t *testing.T, f *checkoutFixture, id string, payID int64) {
	t.Helper()
	if err := f.s.applyPayment(context.Background(), mercadopago.Payment{ID: payID, Status: "rejected", StatusDetail: "cc_rejected_other_reason", ExternalReference: id}); err != nil {
		t.Fatal(err)
	}
}

func pageApproval(t *testing.T, f *checkoutFixture, o orders.Order, payID int64) {
	t.Helper()
	if err := f.s.applyPayment(context.Background(), mercadopago.Payment{ID: payID, Status: "approved", ExternalReference: o.ID, AmountBRL: o.Totals.TotalBRL}); err != nil {
		t.Fatal(err)
	}
}

func heldOrder(t *testing.T, f *checkoutFixture, id string) (orders.Order, bool) {
	t.Helper()
	o, err := f.s.Checkout.Orders.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	var view struct {
		Status orders.Status `json:"status"`
		Held   bool          `json:"held"`
	}
	rec := f.do(t, http.MethodGet, "/api/orders/"+id, nil, storefrontHeaders())
	if err := json.Unmarshal(rec.Body.Bytes(), &view); err != nil || view.Status != orders.EffectiveStatus(o, time.Now()) {
		t.Fatalf("página: %v %s", err, rec.Body.String())
	}
	return o, view.Held
}

// otherTakes tenta, como outro comprador, levar as 2 unidades que o primeiro pedido tinha.
func otherTakes(t *testing.T, f *checkoutFixture) int {
	t.Helper()
	body := validOrderBody(2, 25000)
	body["buyer"] = map[string]string{"name": "Outra Pessoa", "email": "outra@example.com", "phone": "(11) 98888-7777", "cpf": "111.444.777-35"}
	rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
	if rec.Code != http.StatusOK && !strings.Contains(rec.Body.String(), "out_of_stock") {
		t.Fatalf("outro pedido: %d %s", rec.Code, rec.Body.String())
	}
	return rec.Code
}

func TestPageRefusalKeepsTheReservationUntilTheDeadline(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t) // 2 de 3, pela página do Mercado Pago
	pageRefusal(t, f, o.ID, 501)
	got, held := heldOrder(t, f, o.ID)
	if got.Status != orders.StatusFailed || !held {
		t.Fatalf("recusa na página: %s, reservado %v", got.Status, held)
	}
	if code := otherTakes(t, f); code != http.StatusConflict {
		t.Fatalf("outro comprador levou a reserva: %d", code)
	}
	// Nova tentativa lá mesmo, aprovada: vende o que estava reservado.
	pageApproval(t, f, got, 502)
	paid, held := heldOrder(t, f, o.ID)
	if paid.Status != orders.StatusPaid || held || len(f.soldTrades(t)) == 0 {
		t.Fatalf("aprovação depois da recusa: %s, reservado %v, notas %q", paid.Status, held, paid.Notes)
	}
}

func TestPageRefusalReleasesAtTheDeadline(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	pageRefusal(t, f, o.ID, 501)
	if _, err := f.s.Checkout.Orders.Update(o.ID, func(o *orders.Order) { o.ExpiresAt = time.Now().Add(-time.Second) }); err != nil {
		t.Fatal(err)
	}
	if _, held := heldOrder(t, f, o.ID); held {
		t.Fatal("segue reservado depois do prazo")
	}
	if code := otherTakes(t, f); code != http.StatusOK {
		t.Fatalf("estoque não voltou depois do prazo: %d", code)
	}
}

// Recusa do cartão no site solta, como no 110: o site confere o estoque antes de cobrar de novo.
func TestSiteCardRefusalStillReleases(t *testing.T) {
	d := newCardDesk(t)
	d.answers("rejected", false)
	d.touch(t)
	if o, held := heldOrder(t, d.f, d.id); o.Status != orders.StatusFailed || held || o.MP.HeldAfterRefusal {
		t.Fatalf("recusa no site: %s, reservado %v", o.Status, held)
	}
	if code := otherTakes(t, d.f); code != http.StatusOK {
		t.Fatalf("a recusa no site não soltou: %d", code)
	}
}

// Recusado na página e depois no site: a recusa do site solta.
func TestSiteRefusalAfterPageRefusalReleases(t *testing.T) {
	d := newCardDesk(t)
	pageRefusal(t, d.f, d.id, 501)
	if _, held := heldOrder(t, d.f, d.id); !held {
		t.Fatal("recusa na página não segurou")
	}
	d.answers("rejected", false)
	d.touch(t) // o site confere o estoque, que é dele mesmo, e cobra
	if len(d.gw.inputs) != 1 {
		t.Fatalf("cobranças %d", len(d.gw.inputs))
	}
	if _, held := heldOrder(t, d.f, d.id); held {
		t.Fatal("segue reservado depois da recusa no site")
	}
}

// Recusado na página, a pessoa volta ao site e paga com cartão: os itens ainda são dela.
func TestSiteCardAfterPageRefusalCharges(t *testing.T) {
	d := newCardDesk(t)
	pageRefusal(t, d.f, d.id, 501)
	d.answers("approved", false)
	d.want(t, "cartão no site", d.touch(t), http.StatusOK, approved, 1)
	if o, held := heldOrder(t, d.f, d.id); o.Status != orders.StatusPaid || held || o.MP.HeldAfterRefusal {
		t.Fatalf("depois de pagar no site: %s, reservado %v", o.Status, held)
	}
}

// A recuperação por WhatsApp segue igual: o pedido recusado continua elegível.
func TestPageRefusalKeepsRecoveryReason(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	pageRefusal(t, f, o.ID, 501)
	got, _ := heldOrder(t, f, o.ID)
	if _, reason, ok := failedAt(got, time.Now()); !ok || reason != recoveryReasonFail {
		t.Fatalf("recuperação: %v %s", ok, reason)
	}
}
