package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"testing"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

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
