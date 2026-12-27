package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/orders"
)

// Marca da baixa de antes da G909: o aprovado chegou com o pedido cancelado, o estoque não
// gravou e o pedido ficou esperando com StockPending.Was cancelado. Decisão do CEO (24/12,
// opção a): a próxima tentativa põe o pedido em Problemas, igual à G909. A marca sai, nada
// sai do estoque, nenhuma venda é registrada e o pedido volta a cancelado. Preço, pagamento
// e estorno ficam como estavam.

// legacyMark grava no pedido cancelado a marca que o código de antes da G909 deixava: o
// pagamento como do pedido, aprovado, e a espera da baixa com Was cancelado.
func (f *checkoutFixture) legacyMark(t *testing.T, id string, payID int64) orders.Order {
	t.Helper()
	o, err := f.s.Checkout.Orders.TransactAll(id, func(x *orders.Order, _ []*orders.Order) error {
		x.MP.PaymentID, x.MP.Status, x.MP.Method = payID, "approved", "pix"
		x.HoldPaid(payID, orders.StatusCancelled, false, time.Now())
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if o.Status != orders.StatusPending || o.StockPending == nil || o.StockPending.Was != orders.StatusCancelled {
		t.Fatalf("marca antiga = %s, %+v", o.Status, o.StockPending)
	}
	return o
}

// withoutLegacyPark é o pedido sem o que a saída da marca antiga muda: situação, marca,
// tentativas, notas, hora da consulta e da gravação. O resto (linhas, preços, totais,
// cupom, pagamento, devoluções e estorno) tem de ficar igual.
func withoutLegacyPark(t *testing.T, o orders.Order) string {
	t.Helper()
	o.Status, o.StockPending = "", nil
	o.MP.Attempts, o.MP.CheckedAt, o.Notes, o.UpdatedAt = nil, time.Time{}, "", time.Time{}
	b, err := json.Marshal(o)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestLegacyCancelledMarkGoesToProblems(t *testing.T) {
	for _, tc := range []struct {
		name  string
		first func(f *checkoutFixture, t *testing.T, id string)
	}{
		{"aviso do Mercado Pago", func(f *checkoutFixture, t *testing.T, _ string) { f.notice(t, 1, http.StatusOK) }},
		{"conferência automática", func(f *checkoutFixture, t *testing.T, id string) {
			if err := f.tick(t, id); err != nil {
				t.Fatal(err)
			}
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := splitFiles(t, checkoutServer(t))
			o := f.createOrder(t)
			if rec := f.do(t, http.MethodPatch, "/api/orders/"+o.ID, map[string]string{"status": "cancelled"}, adminHeaders); rec.Code != http.StatusOK {
				t.Fatalf("cancelar = %d %s", rec.Code, rec.Body)
			}
			before := f.legacyMark(t, o.ID, 1)
			f.put(o, 1, "approved")

			log := logOf(t, func() { tc.first(f, t, o.ID) })
			if !strings.Contains(log, "pagamento 1 aprovado com o pedido cancelado") {
				t.Fatalf("log = %q", log)
			}
			// A nova tentativa, pelo aviso e pela conferência, não repete nada.
			f.notice(t, 1, http.StatusOK)
			if err := f.tick(t, o.ID); err != nil {
				t.Fatal(err)
			}
			f.notice(t, 1, http.StatusOK)

			got := f.order(t, o.ID)
			if got.Status != orders.StatusCancelled || got.StockPending != nil || !got.PaidAt.IsZero() {
				t.Fatalf("pedido = %s, marca %+v, pago em %v", got.Status, got.StockPending, got.PaidAt)
			}
			if n := unitsSold(t, f.store); n != 0 {
				t.Fatalf("unidades vendidas = %d", n)
			}
			if strings.Count(got.Notes, "pago depois de cancelado: pagamento duplicado 1,") != 1 || strings.Count(got.Notes, "pagamento duplicado 1") != 1 {
				t.Fatalf("notas = %q", got.Notes)
			}
			if a, ok := attemptOf(got, 1); !ok || a.Status != "approved" {
				t.Fatalf("tentativa = %+v", got.MP.Attempts)
			}
			if b, g := withoutLegacyPark(t, before), withoutLegacyPark(t, got); b != g {
				t.Fatalf("mudou além da marca:\nantes  %s\ndepois %s", b, g)
			}
			// No painel: cancelado, com a nota e a tentativa que põem o pedido em Problemas
			// (web/src/extraPayment.ts, parkedOwn).
			p := f.panelOrder(t, o.ID)
			notes, _ := p["notes"].(string)
			if p["status"] != "cancelled" || p["stockPending"] != nil || !strings.Contains(notes, "pago depois de cancelado: pagamento duplicado 1,") {
				t.Fatalf("painel: %v %v %q", p["status"], p["stockPending"], notes)
			}
		})
	}
}
