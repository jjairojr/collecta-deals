package api

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// privateInLog é o que o pedido de teste traz do comprador e não pode ir ao log.
var privateInLog = []string{testPixCode, testPixQR, "52998224725", "529.982.247-25", "ana@example.com", "99999", "Souza", "04538", "Faria Lima"}

func checkNoPrivate(t *testing.T, log string) {
	t.Helper()
	for _, private := range privateInLog {
		if strings.Contains(log, private) {
			t.Fatalf("o log mostra %q:\n%s", private, log)
		}
	}
}

// refusingGateway recusa a página do Mercado Pago com o erro já limpo de failure.go.
type refusingGateway struct {
	*fakeGateway
}

func (g refusingGateway) CreatePreference(context.Context, mercadopago.PreferenceInput) (mercadopago.Preference, error) {
	return mercadopago.Preference{}, errors.New("página de pagamento recusada pelo Mercado Pago, HTTP 400, código invalid_items")
}

func TestOrderCreateRefusedPageLogsOneLine(t *testing.T) {
	f := checkoutServer(t)
	f.s.Checkout.Gateway = refusingGateway{f.gw}
	var rec int
	log := captureStdout(t, func() {
		rec = f.do(t, http.MethodPost, "/api/orders", validOrderBody(1, 25000), storefrontHeaders()).Code
	})
	if rec != http.StatusBadGateway {
		t.Fatalf("status %d", rec)
	}
	all, _ := f.s.Checkout.Orders.List()
	if len(all) != 1 || all[0].Status != orders.StatusCancelled {
		t.Fatalf("pedidos = %+v", all)
	}
	want := "[CHECKOUT] pedido #1 cancelado, página de pagamento recusada pelo Mercado Pago, HTTP 400, código invalid_items\n"
	if strings.Count(log, "[CHECKOUT] pedido #1 cancelado") != 1 || !strings.Contains(log, want) {
		t.Fatalf("log = %q", log)
	}
	checkNoPrivate(t, log)
}
