package api

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"testing"
	"time"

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

func TestOrderCreateLogsStepTimes(t *testing.T) {
	stepLine := regexp.MustCompile(`\[CHECKOUT\] pedido #(\d+) criado: frete \d+ ms, página do MP \d+ ms, Pix (\d+ ms|-)\n`)
	for _, c := range []struct {
		name string
		body func() map[string]interface{}
		pix  bool
	}{
		{"pix no site", pixOrderBody, true},
		{"cartão", cardOrderBody, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			f, _ := pixServer(t, true)
			log := captureStdout(t, func() { createCardOrder(t, f, c.body()) })
			lines := stepLine.FindAllStringSubmatch(log, -1)
			if len(lines) != 1 || lines[0][1] != "1" || (lines[0][2] == "-") == c.pix {
				t.Fatalf("log = %q", log)
			}
			checkNoPrivate(t, log)
		})
	}
}

func TestOrderStepsFormat(t *testing.T) {
	st := orderSteps{shipping: 1234 * time.Millisecond, page: 56 * time.Millisecond, pix: 7890 * time.Millisecond, pixTried: true}
	if got := st.String(); got != "frete 1234 ms, página do MP 56 ms, Pix 7890 ms" {
		t.Fatalf("passos = %q", got)
	}
	st.pixTried = false
	if got := st.String(); got != "frete 1234 ms, página do MP 56 ms, Pix -" {
		t.Fatalf("sem Pix = %q", got)
	}
}
