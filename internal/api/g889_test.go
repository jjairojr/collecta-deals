package api

import (
	"errors"
	"net/http"
	"strings"
	"testing"

	"opdeals/internal/mercadopago"
)

// G889: o panic na cobrança com cartão vai ao registro só com uma marca fixa e o
// tipo do valor. O valor, que pode trazer dado do pagamento, não aparece.
func TestG889CardPanicLogsOnlyTypeAndMark(t *testing.T) {
	const secret = "tok-inventado-4111111111111111"
	type cardState struct{ Token string }
	for _, tc := range []struct {
		name  string
		value any
		kind  string
	}{
		{"texto", "cobrança " + secret, "(string)"},
		{"erro", errors.New("mercadopago: " + secret), "(*errors.errorString)"},
		{"estrutura", cardState{Token: secret}, "(api.cardState)"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f, gw := cardServer(t, true, "APP_USR-pub")
			gw.reply = func(mercadopago.CardPaymentInput) (mercadopago.CardPayment, error) { panic(tc.value) }
			id := createCardOrder(t, f, cardOrderBody()).ID
			var code int
			var body string
			out := logOf(t, func() {
				rec := f.do(t, http.MethodPost, "/api/orders/"+id+"/card", payBody(1), storefrontHeaders())
				code, body = rec.Code, rec.Body.String()
			})
			if code != http.StatusBadGateway || !strings.Contains(body, `"mayHaveCharged":true`) {
				t.Fatalf("%d %s", code, body)
			}
			want := "[CHECKOUT] cartão no site: erro interno: " + cardPanicMark + " " + tc.kind
			if !strings.Contains(out, want) {
				t.Fatalf("registro sem %q:\n%s", want, out)
			}
			if strings.Contains(out, secret) || strings.Contains(out, "4111") {
				t.Fatalf("o valor do panic foi ao registro:\n%s", out)
			}
		})
	}
}
