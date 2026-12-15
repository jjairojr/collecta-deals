package mercadopago

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"

	"github.com/mercadopago/sdk-go/pkg/config"
	"github.com/mercadopago/sdk-go/pkg/preference"
)

const buyerText = "Beatriz Fictícia, 5562988887777, bia.ficticia@example.com, CPF 52998224725, Rua das Acácias Falsas 4321"

var networkDown stub = func(*http.Request) (*http.Response, error) { return nil, errors.New("dial: " + buyerText) }

func sameError(t *testing.T, err error, want string) {
	t.Helper()
	if err == nil || err.Error() != want {
		t.Errorf("erro = %v\nquero %s", err, want)
	}
	if errors.Unwrap(err) != nil {
		t.Errorf("o erro original segue embrulhado: %v", errors.Unwrap(err))
	}
}

func TestCreatePreferenceErrorsCarryOnlyKnownText(t *testing.T) {
	for _, tc := range []struct {
		name string
		mp   stub
		want string
	}{
		{"recusada com código", reply(400, `{"message":"`+buyerText+`","error":"invalid_items","cause":[]}`), "página de pagamento recusada pelo Mercado Pago, HTTP 400, código invalid_items"},
		{"código fora da lista", reply(400, `{"error":"`+buyerText+`","cause":[{"code":"`+buyerText+`"},{"code":74000000}]}`), "página de pagamento recusada pelo Mercado Pago, HTTP 400, código outro"},
		{"texto solto", reply(403, buyerText), "página de pagamento recusada pelo Mercado Pago, HTTP 403"},
		{"fora do ar", reply(503, buyerText), "página de pagamento não criada pelo Mercado Pago, HTTP 503"},
		{"rede", networkDown, "página de pagamento não criada, Mercado Pago sem resposta: falha de rede ou de leitura da resposta"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cfg, err := config.New("TEST-token", config.WithHTTPClient(tc.mp))
			if err != nil {
				t.Fatal(err)
			}
			_, err = (&Client{prefs: preference.NewClient(cfg)}).CreatePreference(context.Background(), PreferenceInput{OrderID: "abc"})
			sameError(t, err, tc.want)
		})
	}
}

func TestGetPaymentErrorsCarryOnlyKnownText(t *testing.T) {
	for want, mp := range map[string]stub{
		"mercadopago payment 7: HTTP 404":                                reply(404, `{"message":"`+buyerText+`"}`),
		"mercadopago payment 7: HTTP 500":                                reply(500, buyerText),
		"mercadopago payment 7: resposta ilegível":                       reply(200, buyerText),
		"mercadopago payment 7: falha de rede ou de leitura da resposta": networkDown,
	} {
		_, err := clientWith(t, mp).GetPayment(context.Background(), 7)
		sameError(t, err, want)
	}
}

func TestFailureCodesOnlyFromTheList(t *testing.T) {
	for raw, want := range map[string]string{
		`{"cause":[{"code":2067},{"code":"3034"},{"code":2067}]}`:                           "2067,3034",
		`{"cause":[{"code":52998224725},{"code":4321},{"code":"` + buyerText + `"}]}`:       "outro",
		`{"error":"bad_request","cause":[{"code":2006,"description":"` + buyerText + `"}]}`: "2006",
		`{"cause":"` + buyerText + `"}`:                                                     "",
		buyerText:                                                                           "",
	} {
		if got := failureCodes([]byte(raw), paymentCodes); got != want || strings.Contains(got, "Beatriz") {
			t.Errorf("%s: %q; quero %q", raw, got, want)
		}
	}
}
