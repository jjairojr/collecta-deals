package api

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/trades"
)

// Lote 206, G667: o pedido que não segura mais o estoque (vencido, recusado ou cancelado) e
// é pago depois não tira a unidade que outro comprador reservou.

const takenNote = "sem estoque livre: a unidade está reservada para outro pedido"

// paid aprova o pagamento payID para o pedido, pelo aviso do Mercado Pago.
func (f *checkoutFixture) paid(t *testing.T, o orders.Order, payID int64) orders.Order {
	t.Helper()
	f.gw.mu.Lock()
	f.gw.payments[payID] = mercadopago.Payment{ID: payID, Status: "approved", ExternalReference: o.ID, AmountBRL: o.Totals.TotalBRL, Method: "pix"}
	f.gw.mu.Unlock()
	f.notify(t, payID)
	return f.order(t, o.ID)
}

// lapsed são os pedidos de 2 das 3 unidades que já soltaram a reserva sem cancelar.
var lapsed = []struct {
	name, reason string
	status       orders.Status
	make         func(t *testing.T) (*checkoutFixture, orders.Order)
}{
	{"Pix vencido", "vencido", orders.StatusExpired, func(t *testing.T) (*checkoutFixture, orders.Order) {
		f, _ := pixServer(t, true)
		o := mustCreate(t, f, pixOrderBody())
		f.expire(t, o.ID)
		return f, f.order(t, o.ID)
	}},
	{"Pix recusado", "recusado", orders.StatusFailed, func(t *testing.T) (*checkoutFixture, orders.Order) {
		f, gw := pixServer(t, true)
		o := mustCreate(t, f, pixOrderBody())
		gw.move(o.MP.Pix.PaymentID, "rejected", "rejected_by_bank")
		f.notify(t, o.MP.Pix.PaymentID)
		return f, f.order(t, o.ID)
	}},
	{"cartão recusado no site", "recusado", orders.StatusFailed, func(t *testing.T) (*checkoutFixture, orders.Order) {
		d := newCardDesk(t)
		d.refuse(t)
		return d.f, d.order(t)
	}},
	{"página recusada e prazo vencido", "recusado", orders.StatusFailed, func(t *testing.T) (*checkoutFixture, orders.Order) {
		f := checkoutServer(t)
		o := f.createOrder(t)
		pageRefusal(t, f, o.ID, 501)
		f.expire(t, o.ID)
		return f, f.order(t, o.ID)
	}},
}

func wantLapsed(t *testing.T, o orders.Order, status orders.Status) {
	t.Helper()
	if now := time.Now(); orders.EffectiveStatus(o, now) != status || o.Reserves(now) {
		t.Fatalf("antes do pagamento: %s, reserva %v", orders.EffectiveStatus(o, now), o.Reserves(now))
	}
}

func TestLatePaymentDoesNotTakeAnotherBuyersUnit(t *testing.T) {
	for _, c := range lapsed {
		t.Run(c.name, func(t *testing.T) {
			f, late := c.make(t)
			wantLapsed(t, late, c.status)
			other := mustCreate(t, f, otherBuyer(validOrderBody(2, 25000)))

			got := f.paid(t, late, 700)
			if got.Status != orders.StatusOversold || got.MP.PaymentID != 700 ||
				!strings.Contains(got.Notes, "pagamento 700 aprovado com o pedido já "+c.reason) || !strings.Contains(got.Notes, takenNote) {
				t.Fatalf("pago atrasado: %s %q", got.Status, got.Notes)
			}
			if n := soldUnits(f.soldTrades(t)); n != 0 {
				t.Fatalf("vendeu %d unidades do outro comprador", n)
			}
			if b := f.paid(t, other, 701); b.Status != orders.StatusPaid || soldUnits(f.soldTrades(t)) != 2 {
				t.Fatalf("outro comprador: %s %q", b.Status, b.Notes)
			}
			f.notify(t, 700)
			if again := f.order(t, late.ID); again.Status != got.Status || again.Notes != got.Notes {
				t.Fatalf("aviso repetido mudou o pedido: %s %q", again.Status, again.Notes)
			}
		})
	}
}

// Igual a hoje: com unidade livre, ou só com a reserva nova do próprio comprador, o
// pagamento atrasado vende e não deixa nota.
func TestLatePaymentStillSellsWhatIsFree(t *testing.T) {
	for _, c := range lapsed {
		for _, holder := range []string{"ninguém", "outro comprador, 1 de 3", "o próprio comprador"} {
			t.Run(c.name+"/"+holder, func(t *testing.T) {
				f, late := c.make(t)
				wantLapsed(t, late, c.status)
				switch holder {
				case "outro comprador, 1 de 3":
					mustCreate(t, f, otherBuyer(validOrderBody(1, 25000)))
				case "o próprio comprador":
					mustCreate(t, f, validOrderBody(2, 25000))
					late = f.order(t, late.ID)
				}
				got := f.paid(t, late, 700)
				// Trocado pela nova tentativa do mesmo comprador: cancelado, e o pago
				// depois fica em Problemas, sem vender (G909, CEO 21/12).
				if late.Status == orders.StatusCancelled {
					if got.Status != orders.StatusCancelled || !strings.Contains(got.Notes, "pago depois de cancelado: pagamento duplicado 700") || soldUnits(f.soldTrades(t)) != 0 {
						t.Fatalf("cancelado pago: %s %q", got.Status, got.Notes)
					}
					return
				}
				if got.Status != orders.StatusPaid || soldUnits(f.soldTrades(t)) != 2 {
					t.Fatalf("pago atrasado: %s %q", got.Status, got.Notes)
				}
				if late.Status != orders.StatusCancelled && got.Notes != late.Notes {
					t.Fatalf("nota nova: %q", got.Notes)
				}
			})
		}
	}
}

func TestLatePaymentOfAnotherAmountStaysWithTheStore(t *testing.T) {
	f, late := lapsed[0].make(t)
	mustCreate(t, f, otherBuyer(validOrderBody(2, 25000)))
	late.Totals.TotalBRL -= 10
	got := f.paid(t, late, 700)
	if got.Status != orders.StatusFailed || !strings.Contains(got.Notes, "difere do total") || strings.Contains(got.Notes, takenNote) {
		t.Fatalf("valor diferente: %s %q", got.Status, got.Notes)
	}
}

// O kit saiu do ar depois do pedido, mas as unidades estão na loja: vende, como hoje.
func TestLatePaymentOfAKitNoLongerOnSaleStillSells(t *testing.T) {
	for _, status := range []orders.Status{orders.StatusExpired, orders.StatusCancelled} {
		t.Run(string(status), func(t *testing.T) {
			k := kitServer(t)
			o := k.placeOrder(t, kitOrderBody(0, orderLine(k.kit3.SKU, 2, 8000)))
			if rec := k.do(t, http.MethodPut, "/api/kits/"+k.kit3.ID, map[string]any{"listed": false}, adminHeaders); rec.Code != http.StatusOK {
				t.Fatalf("tirar o kit do ar: %d %s", rec.Code, rec.Body)
			}
			if _, err := k.s.Checkout.Orders.Update(o.ID, func(o *orders.Order) { o.Status = status }); err != nil {
				t.Fatal(err)
			}
			got := k.paid(t, o, 700)
			if status == orders.StatusCancelled {
				// G909 (CEO, 21/12): o cancelado pago não vende, vai para Problemas.
				if got.Status != orders.StatusCancelled || k.packUnits(t, "sold") != 0 || !strings.Contains(got.Notes, "pago depois de cancelado") {
					t.Fatalf("kit cancelado: %s %q, vendidas %d", got.Status, got.Notes, k.packUnits(t, "sold"))
				}
				return
			}
			if got.Status != orders.StatusPaid || k.packUnits(t, "sold") != 6 {
				t.Fatalf("kit fora do ar: %s %q", got.Status, got.Notes)
			}
		})
	}
}

// O kit e a unidade avulsa saem do mesmo estoque: 10 unidades, 6 no kit vencido e 6 avulsas
// reservadas por outro comprador.
func TestLateKitDoesNotTakeLooseUnitsReservedByAnother(t *testing.T) {
	k := kitServer(t)
	o := k.placeOrder(t, kitOrderBody(0, orderLine(k.kit3.SKU, 2, 8000)))
	k.expire(t, o.ID)
	k.placeOrder(t, kitOrderBody(1, orderLine(packSKU, 6, 3000)))
	if got := k.paid(t, o, 700); got.Status != orders.StatusOversold || k.packUnits(t, "sold") != 0 {
		t.Fatalf("kit vencido: %s %q", got.Status, got.Notes)
	}
}

// As caixas reservadas por outro comprador podem estar dentro do case fechado.
func TestLateCaseDoesNotTakeBoxesReservedByAnother(t *testing.T) {
	p := packServer(t, 1)
	o := p.placeOrder(t, kitOrderBody(0, orderLine(linkCaseSKU, 2, 800000)))
	p.expire(t, o.ID)
	p.placeOrder(t, kitOrderBody(1, orderLine(linkBoxSKU, 3, 70000)))
	if got := p.paid(t, o, 700); got.Status != orders.StatusOversold || p.held(t, linkCaseSKU) != 2 {
		t.Fatalf("case vencido: %s %q", got.Status, got.Notes)
	}
}

// A baixa entrou no estoque, mas o pedido não gravou. O aviso repetido reconhece a própria
// venda, mesmo com o resto reservado por outro comprador.
func TestLatePaymentRetryKeepsItsOwnSale(t *testing.T) {
	f, late := lapsed[0].make(t)
	more, err := f.store.Add(trades.Trade{Number: "OP16-080", Name: "Teach", Set: "OP16", Qty: 2, BuyBRL: 100, BuyDate: "2026-10-01", Status: "holding"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.store.SetListings(map[string]trades.Listing{more.ID: {AskBRL: 250, Listed: true}}); err != nil {
		t.Fatal(err)
	}
	f.paid(t, late, 700) // 2 de 5
	if _, err := f.s.Checkout.Orders.Update(late.ID, func(o *orders.Order) { *o = late }); err != nil {
		t.Fatal(err)
	}
	mustCreate(t, f, otherBuyer(validOrderBody(2, 25000))) // 2 das 3 que sobraram
	if got := f.paid(t, late, 700); got.Status != orders.StatusPaid || soldUnits(f.soldTrades(t)) != 2 {
		t.Fatalf("aviso repetido: %s %q, vendidas %d", got.Status, got.Notes, soldUnits(f.soldTrades(t)))
	}
}

// Lote 117 igual: cobrado com o envio do cartão em aberto, o pedido novo do mesmo comprador
// é cancelado, também quando a unidade já é de outro.
func TestLateOpenCardWithoutStockStillCancelsTheNewerOrder(t *testing.T) {
	d := newCardDesk(t) // 2 de 3
	openUnanswered(t, d, "approved")
	d.f.expire(t, d.id)
	newer := sameBuyer(t, d, "pix") // 1
	other := mustCreate(t, d.f, otherBuyer(validOrderBody(2, 25000)))
	approveLate(t, d, d.order(t))
	wantKept(t, d, d.id, "antigo", orders.StatusOversold)
	wantKept(t, d, newer, "novo do mesmo comprador", orders.StatusCancelled)
	wantKept(t, d, other.ID, "outro comprador", orders.StatusPending)
}
