package api

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"opdeals/internal/orders"
	"opdeals/internal/shipping"
)

// G1276: erro ao ler os pedidos na hora de juntar vira erro_interno (500) com a linha
// "criar pedido, ler pedidos" no log, e não join_not_found.
func TestOrderJoinReadErrorIsInternal(t *testing.T) {
	f := checkoutServer(t)
	old := joinOrders
	joinOrders = func(*orders.Store) ([]orders.Order, error) { return nil, errors.New("disco ilegível") }
	defer func() { joinOrders = old }()
	body := validOrderBody(1, 25000)
	delete(body, "address")
	body["shipping"] = map[string]interface{}{"serviceID": shipping.JoinServiceID, "priceBRL": 0, "joinOrder": 1}

	var rec *httptest.ResponseRecorder
	log := captureStdout(t, func() {
		rec = f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
	})
	wantOrderError(t, rec, http.StatusInternalServerError, "erro_interno", "ilegível")
	if !strings.Contains(log, "[CHECKOUT] criar pedido, ler pedidos: disco ilegível\n") {
		t.Fatalf("sem a linha do erro no log:\n%s", log)
	}
	if all, _ := f.s.Checkout.Orders.List(); len(all) != 0 {
		t.Fatalf("pedido gravado: %+v", all)
	}
}
