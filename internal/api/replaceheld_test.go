package api

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"opdeals/internal/orders"
)

// Lote 143 (G430): quando o pedido anterior do mesmo comprador é pago (lote 117), o pedido
// novo recusado na página do Mercado Pago e ainda segurado (lote 116) também é cancelado.

// lastUnit diz se outro comprador consegue levar 1 unidade.
func lastUnit(t *testing.T, d *cardDesk) int {
	t.Helper()
	rec := d.f.do(t, http.MethodPost, "/api/orders", otherBuyerBody(validOrderBody(1, 25000)), storefrontHeaders())
	if rec.Code != http.StatusOK && rec.Code != http.StatusConflict {
		t.Fatalf("outro comprador: %d %s", rec.Code, rec.Body.String())
	}
	return rec.Code
}

func heldNewer(t *testing.T, d *cardDesk, method string) string {
	t.Helper()
	id := sameBuyer(t, d, method)
	pageRefusal(t, d.f, id, 601)
	if o, held := heldOrder(t, d.f, id); o.Status != orders.StatusFailed || !held {
		t.Fatalf("recusa na página: %s, reservado %v", o.Status, held)
	}
	return id
}

func TestPaidOldOrderCancelsNewerHeldRefusal(t *testing.T) {
	for _, method := range []string{"pix", "card"} {
		t.Run(method, func(t *testing.T) {
			d := newCardDesk(t)
			openUnanswered(t, d, "approved")
			old := keptStatus(t, d, d.id)
			newer := heldNewer(t, d, method)
			if code := lastUnit(t, d); code != http.StatusConflict {
				t.Fatalf("a recusa segurada soltou antes da hora: %d", code)
			}
			approveLate(t, d, old)
			wantKept(t, d, d.id, "antigo", orders.StatusPaid)
			n := wantKept(t, d, newer, "recusado segurado", orders.StatusCancelled)
			if n.ReplacedBy != old.Number {
				t.Fatalf("substituído por %d", n.ReplacedBy)
			}
			var view map[string]any
			rec := d.f.do(t, http.MethodGet, "/api/orders/"+newer, nil, storefrontHeaders())
			if err := json.Unmarshal(rec.Body.Bytes(), &view); err != nil {
				t.Fatal(err)
			}
			// Nunca os dois juntos (CEO, lote 116): cancelado com substituto, sem "reservado".
			if view["status"] != string(orders.StatusCancelled) || view["replacedBy"] != float64(old.Number) || view["held"] == true || view["initPoint"] != nil {
				t.Fatalf("página do recusado: %s", rec.Body.String())
			}
			if code := lastUnit(t, d); code != http.StatusOK {
				t.Fatalf("a unidade do recusado não voltou: %d", code)
			}
		})
	}
}

// Igual a hoje: recusa segurada sem outro pedido pago segue segurada.
func TestHeldRefusalWithoutOtherPaidStaysHeld(t *testing.T) {
	d := newCardDesk(t)
	p := openUnanswered(t, d, "rejected")
	newer := heldNewer(t, d, "pix")
	if err := d.f.s.applyPayment(context.Background(), p); err != nil {
		t.Fatal(err)
	}
	wantKept(t, d, d.id, "antigo recusado no site", orders.StatusFailed)
	if o, held := heldOrder(t, d.f, newer); o.Status != orders.StatusFailed || !held || o.ReplacedBy != 0 {
		t.Fatalf("novo: %s, reservado %v, substituído por %d", o.Status, held, o.ReplacedBy)
	}
}

// Igual a hoje: recusado que já não segura (prazo passado, ou recusa no site) não é tocado.
func TestPaidOldOrderLeavesUnheldRefusalAlone(t *testing.T) {
	t.Run("prazo passado", func(t *testing.T) {
		d := newCardDesk(t)
		openUnanswered(t, d, "approved")
		old := keptStatus(t, d, d.id)
		newer := heldNewer(t, d, "pix")
		if _, err := d.f.s.Checkout.Orders.Update(newer, func(o *orders.Order) { o.ExpiresAt = time.Now().Add(-time.Second) }); err != nil {
			t.Fatal(err)
		}
		approveLate(t, d, old)
		if n := wantKept(t, d, newer, "recusado vencido", orders.StatusFailed); n.ReplacedBy != 0 {
			t.Fatalf("marcou o vencido: %d", n.ReplacedBy)
		}
	})
	t.Run("recusa no site", func(t *testing.T) {
		d := newCardDesk(t)
		openUnanswered(t, d, "approved")
		old := keptStatus(t, d, d.id)
		e := &cardDesk{f: d.f, gw: d.gw, id: sameBuyer(t, d, "card")}
		e.answers("rejected", false)
		e.touch(t)
		if o, held := heldOrder(t, d.f, e.id); o.Status != orders.StatusFailed || held {
			t.Fatalf("recusa no site: %s, reservado %v", o.Status, held)
		}
		approveLate(t, d, old)
		if n := wantKept(t, d, e.id, "recusado no site", orders.StatusFailed); n.ReplacedBy != 0 {
			t.Fatalf("marcou o recusado no site: %d", n.ReplacedBy)
		}
	})
}

// Igual a hoje: recusa segurada de outro comprador não é tocada.
func TestPaidOldOrderLeavesOtherBuyersHeldRefusal(t *testing.T) {
	d := newCardDesk(t)
	openUnanswered(t, d, "approved")
	old := keptStatus(t, d, d.id)
	other := createCardOrder(t, d.f, otherBuyerBody(validOrderBody(1, 25000))).ID
	pageRefusal(t, d.f, other, 602)
	approveLate(t, d, old)
	if o, held := heldOrder(t, d.f, other); o.Status != orders.StatusFailed || !held || o.ReplacedBy != 0 {
		t.Fatalf("outro comprador: %s, reservado %v, substituído por %d", o.Status, held, o.ReplacedBy)
	}
}
