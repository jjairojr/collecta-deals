package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"testing"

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
