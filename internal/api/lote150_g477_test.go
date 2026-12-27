package api

import (
	"context"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// Lote 150, G477: o pedido cancelado (trocado por nova tentativa ou cancelado no painel)
// tem o Pix cancelado no Mercado Pago, sem fazer ninguém esperar. E, se ainda assim for
// pago, não tira a unidade que outro comprador reservou.

type cancelRecGW struct {
	*pixGatewayFake
	cmu       sync.Mutex
	cancelled []int64
	// hold segura o cancelamento até ser fechado (Mercado Pago lento).
	hold chan struct{}
}

func (g *cancelRecGW) CancelPayment(ctx context.Context, id int64) error {
	if g.hold != nil {
		select {
		case <-g.hold:
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	g.cmu.Lock()
	g.cancelled = append(g.cancelled, id)
	g.cmu.Unlock()
	g.move(id, "cancelled", "by_collector")
	return nil
}

func (g *cancelRecGW) tried() []int64 {
	g.cmu.Lock()
	defer g.cmu.Unlock()
	return slices.Clone(g.cancelled)
}

func (g *cancelRecGW) status(id int64) string {
	g.fakeGateway.mu.Lock()
	defer g.fakeGateway.mu.Unlock()
	return g.payments[id].Status
}

func cancelServer(t *testing.T) (*checkoutFixture, *cancelRecGW) {
	t.Helper()
	f, pg := pixServer(t, true)
	gw := &cancelRecGW{pixGatewayFake: pg}
	f.s.Checkout.Gateway = gw
	return f, gw
}

func mustCreate(t *testing.T, f *checkoutFixture, body map[string]interface{}) orders.Order {
	t.Helper()
	rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("criar pedido: %d %s", rec.Code, rec.Body)
	}
	return createdOrder(t, f, rec.Body.Bytes())
}

func pixLines(qty int) map[string]interface{} {
	b := pixOrderBody()
	b["lines"] = []map[string]interface{}{{"sku": teachSKU, "qty": qty, "unitCents": 25000}}
	return b
}

func TestSupersededOrderPixIsCancelled(t *testing.T) {
	f, gw := cancelServer(t)
	a := mustCreate(t, f, pixLines(2))
	if a.MP.Pix == nil {
		t.Fatal("pedido sem Pix do site")
	}
	mustCreate(t, f, pixLines(1)) // o mesmo comprador troca o carrinho
	f.s.pixCancels.Wait()
	got := f.order(t, a.ID)
	if got.Status != orders.StatusCancelled {
		t.Fatalf("pedido trocado ficou %s", got.Status)
	}
	if !slices.Contains(gw.tried(), a.MP.Pix.PaymentID) || gw.status(a.MP.Pix.PaymentID) != "cancelled" {
		t.Fatalf("Pix %d do pedido trocado segue valendo (cancelados %v)", a.MP.Pix.PaymentID, gw.tried())
	}
	if !strings.Contains(got.Notes, "cancelado no Mercado Pago") {
		t.Fatalf("sem nota do cancelamento: %q", got.Notes)
	}
}

func TestPanelCancelCancelsPix(t *testing.T) {
	f, gw := cancelServer(t)
	a := mustCreate(t, f, pixOrderBody())
	rec := f.do(t, http.MethodPatch, "/api/orders/"+a.ID, map[string]string{"status": "cancelled"}, adminHeaders)
	if rec.Code != http.StatusOK {
		t.Fatalf("cancelar no painel: %d %s", rec.Code, rec.Body)
	}
	f.s.pixCancels.Wait()
	if gw.status(a.MP.Pix.PaymentID) != "cancelled" {
		t.Fatalf("Pix %d segue %s depois de cancelar no painel", a.MP.Pix.PaymentID, gw.status(a.MP.Pix.PaymentID))
	}
	// Mudar só a nota de um pedido já cancelado não chama o Mercado Pago de novo.
	f.do(t, http.MethodPatch, "/api/orders/"+a.ID, map[string]string{"notes": "conferido"}, adminHeaders)
	f.do(t, http.MethodPatch, "/api/orders/"+a.ID, map[string]string{"status": "cancelled"}, adminHeaders)
	f.s.pixCancels.Wait()
	if n := len(gw.tried()); n != 1 {
		t.Fatalf("cancelamentos no Mercado Pago = %d, quer 1", n)
	}
}

// Nem o pedido novo nem o painel esperam o Mercado Pago lento (G377).
func TestPixCancelDoesNotHoldTheReply(t *testing.T) {
	f, gw := cancelServer(t)
	gw.hold = make(chan struct{})
	a := mustCreate(t, f, pixLines(2))
	start := time.Now()
	b := mustCreate(t, f, pixLines(1))
	rec := f.do(t, http.MethodPatch, "/api/orders/"+b.ID, map[string]string{"status": "cancelled"}, adminHeaders)
	if took := time.Since(start); took > 2*time.Second || rec.Code != http.StatusOK {
		t.Fatalf("pedido novo e cancelar no painel levaram %s (painel %d) com o Mercado Pago parado", took, rec.Code)
	}
	close(gw.hold)
	f.s.pixCancels.Wait()
	want := []int64{a.MP.Pix.PaymentID, b.MP.Pix.PaymentID}
	if got := gw.tried(); !slices.Contains(got, want[0]) || !slices.Contains(got, want[1]) {
		t.Fatalf("cancelados %v, quer %v", got, want)
	}
}

// O Pix antigo foi pago antes de o cancelamento chegar ao Mercado Pago, e a unidade já é
// de outro comprador. Desde a G909, quem pagou atrasado fica cancelado, em Problemas, e o
// outro recebe.
func TestLatePixDoesNotTakeAnotherBuyersUnit(t *testing.T) {
	f, gw := cancelServer(t)
	a := mustCreate(t, f, pixLines(2)) // Ana, 2 de 3
	mustCreate(t, f, pixLines(1))      // Ana troca para 1: A cancelado
	f.s.pixCancels.Wait()
	b := mustCreate(t, f, otherBuyer(validOrderBody(2, 25000))) // Bruno pega as 2 soltas

	gw.move(a.MP.Pix.PaymentID, "approved", "accredited")
	f.notify(t, a.MP.Pix.PaymentID)
	gotA := f.order(t, a.ID)
	// G909 (CEO, 21/12): o cancelado pago fica cancelado, em Problemas, sem tocar no estoque.
	if gotA.Status != orders.StatusCancelled || !strings.Contains(gotA.Notes, fmt.Sprintf("pago depois de cancelado: pagamento duplicado %d", a.MP.Pix.PaymentID)) ||
		strings.Contains(gotA.Notes, "reservada para outro pedido") || soldUnits(f.soldTrades(t)) != 0 {
		t.Fatalf("pedido pago atrasado: %s %q", gotA.Status, gotA.Notes)
	}
	// O Pix segue sendo o do pedido, sem virar o pagamento dele: só a tentativa fica aprovada.
	if gotA.MP.PaymentID != a.MP.Pix.PaymentID || gotA.MP.Status == "approved" || !gotA.MP.HasApproved() || !gotA.PaidAt.IsZero() {
		t.Fatalf("pagamento: %d %s %+v", gotA.MP.PaymentID, gotA.MP.Status, gotA.MP.Attempts)
	}

	gw.set(mercadopago.Payment{ID: 77, Status: "approved", ExternalReference: b.ID, AmountBRL: b.Totals.TotalBRL, Method: "pix"})
	f.notify(t, 77)
	if gotB := f.order(t, b.ID); gotB.Status != orders.StatusPaid {
		t.Fatalf("pedido do outro comprador: %s %q", gotB.Status, gotB.Notes)
	}
	// Aviso repetido do Pix atrasado não muda nada.
	f.notify(t, a.MP.Pix.PaymentID)
	if again := f.order(t, a.ID); again.Status != orders.StatusCancelled || again.Notes != gotA.Notes {
		t.Fatalf("aviso repetido mudou o pedido: %s %q", again.Status, again.Notes)
	}
}

// Com unidade livre, o pedido cancelado que foi pago também fica cancelado, em Problemas
// (G909). Antes da G909 ele virava pago.
func TestLatePixWithFreeStockStillSettles(t *testing.T) {
	f, gw := cancelServer(t)
	a := mustCreate(t, f, pixLines(2))
	mustCreate(t, f, pixLines(1)) // Ana troca: A cancelado; 1 reservada, 2 livres
	f.s.pixCancels.Wait()
	gw.move(a.MP.Pix.PaymentID, "approved", "accredited")
	f.notify(t, a.MP.Pix.PaymentID)
	got := f.order(t, a.ID)
	// G909 (CEO, 21/12): mesmo com estoque livre, o cancelado pago não vende: Problemas.
	if got.Status != orders.StatusCancelled || !strings.Contains(got.Notes, "pago depois de cancelado") || soldUnits(f.soldTrades(t)) != 0 {
		t.Fatalf("pedido: %s %q", got.Status, got.Notes)
	}
}
