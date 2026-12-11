package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"testing"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/shipping"
)

type quoteReply struct {
	Error          string             `json:"error"`
	Services       []shipping.Service `json:"services"`
	CarriersFailed *bool              `json:"carriersFailed"`
}

func TestShippingQuoteTellsCarrierFailureFromNoDelivery(t *testing.T) {
	f := checkoutServer(t)
	ask := func() quoteReply {
		t.Helper()
		rec := f.do(t, http.MethodPost, "/api/shipping/quote", map[string]any{
			"cep": "01310-100", "lines": []map[string]any{{"sku": teachSKU, "qty": 1, "unitCents": 25000}},
		}, storefrontHeaders())
		var out quoteReply
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusOK {
			t.Fatalf("%d %s", rec.Code, rec.Body.String())
		}
		return out
	}
	pickupAndJoin := func(services []shipping.Service) bool {
		return len(services) == 2 && services[0].ID == shipping.PickupServiceID && services[1].ID == shipping.JoinServiceID
	}

	if out := ask(); out.CarriersFailed != nil || len(out.Services) != 4 {
		t.Fatalf("com frete: %+v", out)
	}
	f.quoter.err = errors.New("melhor envio: HTTP 503")
	if out := ask(); out.CarriersFailed == nil || !*out.CarriersFailed || !pickupAndJoin(out.Services) {
		t.Fatalf("transportadora fora: %+v", out)
	}
	f.quoter.err = fmt.Errorf("melhor envio: %w", shipping.ErrCEP)
	if out := ask(); out.CarriersFailed != nil || !pickupAndJoin(out.Services) {
		t.Fatalf("cep recusado: %+v", out)
	}
	f.quoter.err, f.quoter.list = nil, []shipping.Service{}
	if out := ask(); out.CarriersFailed != nil || !pickupAndJoin(out.Services) {
		t.Fatalf("sem entrega: %+v", out)
	}
}

func TestOrderCreateTellsCarrierFailure(t *testing.T) {
	f, _ := cardServer(t, true, "APP_USR-pub")
	f.quoter.err = errors.New("melhor envio: timeout")
	rec := f.do(t, http.MethodPost, "/api/orders", cardOrderBody(), storefrontHeaders())
	var out quoteReply
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	if rec.Code != http.StatusConflict || out.Error != "shipping_changed" || out.CarriersFailed == nil || !*out.CarriersFailed {
		t.Fatalf("%d %s", rec.Code, rec.Body.String())
	}
}

func TestCardInSiteTellsWhetherItMayHaveCharged(t *testing.T) {
	for _, tc := range []struct {
		name   string
		err    error
		status int
		may    bool
	}{
		{"não respondeu", errors.New("mercadopago pagamento: HTTP 504"), http.StatusBadGateway, true},
		{"nem saiu daqui", fmt.Errorf("sem conexão: %w", mercadopago.ErrNotCharged), http.StatusBadGateway, false},
		{"dado recusado", mercadopago.ErrCardRequest, http.StatusUnprocessableEntity, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f, gw := cardServer(t, true, "APP_USR-pub")
			gw.reply = func(mercadopago.CardPaymentInput) (mercadopago.CardPayment, error) {
				return mercadopago.CardPayment{}, tc.err
			}
			out := createCardOrder(t, f, cardOrderBody())
			rec := f.do(t, http.MethodPost, "/api/orders/"+out.ID+"/card", payBody(1), storefrontHeaders())
			var reply struct {
				May *bool `json:"mayHaveCharged"`
			}
			_ = json.Unmarshal(rec.Body.Bytes(), &reply)
			if rec.Code != tc.status || reply.May == nil || *reply.May != tc.may {
				t.Fatalf("%d %s", rec.Code, rec.Body.String())
			}
			if o, _ := f.s.Checkout.Orders.Get(out.ID); o.Status != orders.StatusPending {
				t.Fatalf("pedido = %s", o.Status)
			}
		})
	}
}
