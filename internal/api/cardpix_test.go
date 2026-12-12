package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// O botão PAGAR NO PIX do site, depois da recusa do cartão no site, só repete o pedido
// pelo caminho de sempre, com o mesmo comprador e o Pix. Aqui, o servidor nessa volta.

func refuseCard(t *testing.T, f *checkoutFixture, gw *cardGatewayFake, id string) {
	t.Helper()
	gw.reply = func(in mercadopago.CardPaymentInput) (mercadopago.CardPayment, error) {
		return mercadopago.CardPayment{Payment: mercadopago.Payment{
			ID: 800 + int64(len(gw.inputs)), Status: "rejected", StatusDetail: "cc_rejected_high_risk",
			ExternalReference: in.OrderID, AmountBRL: in.AmountBRL,
		}}, nil
	}
	rec := f.do(t, http.MethodPost, "/api/orders/"+id+"/card", payBody(1), storefrontHeaders())
	var reply map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &reply)
	if rec.Code != http.StatusOK || reply["status"] != "rejected" {
		t.Fatalf("recusa: %d %v", rec.Code, reply)
	}
	if o, _ := f.s.Checkout.Orders.Get(id); o.Status != orders.StatusFailed {
		t.Fatalf("depois da recusa = %s", o.Status)
	}
}

func pixAfterCard(card map[string]interface{}) map[string]interface{} {
	pix := map[string]interface{}{}
	for k, v := range card {
		pix[k] = v
	}
	pix["paymentMethod"] = "pix"
	pix["lines"] = []map[string]interface{}{{"sku": teachSKU, "qty": 2, "unitCents": 25000}}
	return pix
}

func TestPixAfterRefusedCardKeepsTheCoupon(t *testing.T) {
	f, gw := cardServer(t, true, "APP_USR-pub")
	fc := &fakeCoupons{}
	f.s.Checkout.Coupons = fc

	card := cardOrderBody()
	card["collectaUserId"] = "u1"
	card["couponIds"] = []string{"c1"}
	first := createCardOrder(t, f, card)
	if first.CardForm == nil {
		t.Fatalf("sem o formulário do cartão: %+v", first)
	}
	refuseCard(t, f, gw, first.ID)
	if len(fc.releasedCodes()) != 0 {
		t.Fatalf("a recusa sozinha não solta o cupom: %v", fc.releasedCodes())
	}

	second := createCardOrder(t, f, pixAfterCard(card))
	if second.CardForm != nil {
		t.Fatalf("o Pix não abre o cartão: %+v", second)
	}
	if strings.Join(fc.events, ",") != "reserve,release,reserve" {
		t.Fatalf("o cupom sai do recusado antes de entrar no Pix: %v", fc.events)
	}
	old, _ := f.s.Checkout.Orders.Get(first.ID)
	if old.Status != orders.StatusCancelled || old.CouponsReleasedAt.IsZero() {
		t.Fatalf("recusado = %s %+v", old.Status, old.CouponsReleasedAt)
	}
	got, _ := f.s.Checkout.Orders.Get(second.ID)
	if got.Status != orders.StatusPending || got.PaymentMethod != "pix" || len(got.Coupons) != 1 || got.Coupons[0].ID != "c1" {
		t.Fatalf("pedido no Pix = %s %s %+v", got.Status, got.PaymentMethod, got.Coupons)
	}
}

func TestPixAfterRefusedCardKeepsTheFirstOrderPromo(t *testing.T) {
	f, gw := cardServer(t, true, "APP_USR-pub")
	card := cardOrderBody()
	card["collectaUserId"] = "u1"
	card["promoCode"] = "BEMVINDO"
	first := createCardOrder(t, f, card)
	refuseCard(t, f, gw, first.ID)

	rec := f.do(t, http.MethodPost, "/api/orders", pixAfterCard(card), storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("o cupom de primeira compra vale no Pix depois da recusa: %d %s", rec.Code, rec.Body.String())
	}
	var out createReply
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	got, _ := f.s.Checkout.Orders.Get(out.ID)
	if got.Promo == nil || got.Promo.Code != "BEMVINDO" || got.PaymentMethod != "pix" {
		t.Fatalf("pedido no Pix = %+v %s", got.Promo, got.PaymentMethod)
	}
	if old, _ := f.s.Checkout.Orders.Get(first.ID); old.Status != orders.StatusCancelled {
		t.Fatalf("recusado = %s", old.Status)
	}
}

// O item de teste tem 3 unidades: o pedido no cartão leva todas, a última inclusive.
func lastUnitsCard() map[string]interface{} {
	b := cardOrderBody()
	b["lines"] = []map[string]interface{}{{"sku": teachSKU, "qty": 3, "unitCents": 25000, "cardCents": 28750}}
	return b
}

func TestPixAfterRefusedCardTakesTheLastUnit(t *testing.T) {
	f, gw := cardServer(t, true, "APP_USR-pub")
	card := lastUnitsCard()
	first := createCardOrder(t, f, card)
	refuseCard(t, f, gw, first.ID)

	pix := pixAfterCard(card)
	pix["lines"] = []map[string]interface{}{{"sku": teachSKU, "qty": 3, "unitCents": 25000}}
	rec := f.do(t, http.MethodPost, "/api/orders", pix, storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("o mesmo comprador leva a última unidade no Pix: %d %s", rec.Code, rec.Body.String())
	}
	if old, _ := f.s.Checkout.Orders.Get(first.ID); old.Status != orders.StatusCancelled {
		t.Fatalf("recusado = %s", old.Status)
	}
}

func TestPixAfterRefusedCardWhenSomeoneElseBoughtTheLastUnit(t *testing.T) {
	f, gw := cardServer(t, true, "APP_USR-pub")
	card := lastUnitsCard()
	first := createCardOrder(t, f, card)
	refuseCard(t, f, gw, first.ID)

	// Depois da recusa o item volta à loja (lote 110), e outra pessoa compra.
	other := validOrderBody(3, 25000)
	other["buyer"] = map[string]string{"name": "Bia Lima", "email": "bia@example.com", "phone": "(11) 98888-7777", "cpf": "111.444.777-35"}
	if rec := f.do(t, http.MethodPost, "/api/orders", other, storefrontHeaders()); rec.Code != http.StatusOK {
		t.Fatalf("outra pessoa: %d %s", rec.Code, rec.Body.String())
	}

	pix := pixAfterCard(card)
	pix["lines"] = []map[string]interface{}{{"sku": teachSKU, "qty": 3, "unitCents": 25000}}
	rec := f.do(t, http.MethodPost, "/api/orders", pix, storefrontHeaders())
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "out_of_stock") {
		t.Fatalf("sem estoque, o Pix volta com out_of_stock, que o checkout já mostra: %d %s", rec.Code, rec.Body.String())
	}
}
