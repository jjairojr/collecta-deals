package api

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/orders"
)

// G921: o PATCH que muda a nota e pede Pago ao mesmo tempo. A trava 1 do revive olha
// para as notas de antes da edição, e a recusa não grava a nota nova.

// toPaidWithNotes pede Pago e troca a nota no mesmo PATCH.
func (f *checkoutFixture) toPaidWithNotes(t *testing.T, id, notes string) (int, string) {
	t.Helper()
	var code int
	var body string
	_ = logOf(t, func() {
		rec := f.do(t, http.MethodPatch, "/api/orders/"+id, map[string]string{"status": "paid", "notes": notes}, adminHeaders)
		code, body = rec.Code, rec.Body.String()
	})
	return code, body
}

// refusedWithNotes confere a recusa: 409 com o motivo, e o pedido, a nota e o estoque
// iguais a antes.
func (f *checkoutFixture) refusedWithNotes(t *testing.T, before orders.Order, notes, want string) {
	t.Helper()
	sold := soldUnits(f.soldTrades(t))
	code, body := f.toPaidWithNotes(t, before.ID, notes)
	if code != http.StatusConflict || !strings.Contains(body, want) {
		t.Fatalf("resposta %d %q, esperava %q", code, body, want)
	}
	got := f.order(t, before.ID)
	if got.Status != before.Status || got.Notes != before.Notes || got.Revived != nil {
		t.Fatalf("o pedido mudou na recusa: %s %q", got.Status, got.Notes)
	}
	if n := soldUnits(f.soldTrades(t)); n != sold {
		t.Fatalf("vendeu na recusa: %d → %d", sold, n)
	}
}

// Apagar o "pagamento 8 resolvido" no mesmo PATCH não tira a trava.
func TestReviveKeepsSettledMarkFromBeforeTheEdit(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	parked := f.park(t, cardPayment(8, o.ID, "approved", "accredited", 3))
	before, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) {
		x.Notes = appendNote(x.Notes, "pagamento 8 resolvido")
	})
	if err != nil {
		t.Fatal(err)
	}
	f.refusedWithNotes(t, before, parked.Notes, "o pagamento nº 8 já está marcado como resolvido")
}

// Escrever o "pagamento 8 resolvido" no mesmo PATCH também recusa.
func TestReviveRefusesSettledMarkInTheSameEdit(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	before := f.park(t, cardPayment(8, o.ID, "approved", "accredited", 3))
	f.refusedWithNotes(t, before, appendNote(before.Notes, "pagamento 8 resolvido"), "o pagamento nº 8 já está marcado como resolvido")
}

// Escrever a nota "pago depois de cancelado" no mesmo PATCH não abre a trava 1.
func TestReviveNeedsParkedNoteFromBeforeTheEdit(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	before, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) {
		x.Notes = "pagamento duplicado 8"
		x.MP.RecordAttempt(orders.PaymentAttempt{PaymentID: 8, Status: "approved", AmountBRL: 512}, time.Now())
	})
	if err != nil {
		t.Fatal(err)
	}
	forged := "pago depois de cancelado: pagamento duplicado 8, R$ 512,00 em 27/11 11:20; a loja decide entre enviar e estornar"
	f.refusedWithNotes(t, before, forged, `o pedido não tem a nota "pago depois de cancelado"`)
}

// A nota editada junto fica, e o registro do Pago entra depois dela.
func TestReviveKeepsEditedNotes(t *testing.T) {
	f := checkoutServer(t)
	o := f.cancelledOrder(t, 5*time.Minute)
	parked := f.park(t, cardPayment(8, o.ID, "approved", "accredited", 3))
	edited := appendNote(parked.Notes, "cliente confirmou o endereço")
	if code, body := f.toPaidWithNotes(t, o.ID, edited); code != http.StatusOK {
		t.Fatalf("resposta %d %s", code, body)
	}
	got := f.order(t, o.ID)
	if got.Status != orders.StatusPaid || got.Revived == nil || !strings.HasPrefix(got.Notes, edited) || !strings.Contains(got.Notes, "passado de cancelado para Pago por painel") {
		t.Fatalf("pedido %s %+v %q", got.Status, got.Revived, got.Notes)
	}
}
