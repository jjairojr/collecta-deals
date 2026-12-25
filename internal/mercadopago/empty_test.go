package mercadopago

import (
	"context"
	"errors"
	"net/http"
	"testing"

	"github.com/mercadopago/sdk-go/pkg/config"
	"github.com/mercadopago/sdk-go/pkg/preference"
)

// G755: resposta de sucesso sem conteúdo. A biblioteca devolve nil sem erro nos três casos.
var emptyReplies = map[string]stub{
	"204":         reply(204, ""),
	"corpo vazio": reply(200, ""),
	"null":        reply(200, "null"),
}

func TestCreatePreferenceEmptyReply(t *testing.T) {
	for name, mp := range emptyReplies {
		t.Run(name, func(t *testing.T) {
			cfg, err := config.New("TEST-token", config.WithHTTPClient(mp))
			if err != nil {
				t.Fatal(err)
			}
			pref, err := (&Client{prefs: preference.NewClient(cfg)}).CreatePreference(context.Background(), PreferenceInput{OrderID: "abc"})
			sameError(t, err, "página de pagamento não criada, resposta vazia do Mercado Pago")
			if pref != (Preference{}) {
				t.Errorf("%+v", pref)
			}
		})
	}
}

// Consulta vazia é "não deu para saber": volta erro, nunca um pagamento sem situação.
func TestGetPaymentEmptyReply(t *testing.T) {
	for name, mp := range emptyReplies {
		t.Run(name, func(t *testing.T) {
			pay, err := clientWith(t, mp).GetPayment(context.Background(), 7)
			sameError(t, err, "mercadopago payment 7: resposta vazia")
			if pay != (Payment{}) {
				t.Errorf("%+v", pay)
			}
		})
	}
}

// As outras chamadas já tratavam a resposta vazia; o teste guarda isso.
func TestOtherCallsEmptyReply(t *testing.T) {
	for name, mp := range emptyReplies {
		t.Run(name, func(t *testing.T) {
			c := clientWith(t, mp)
			c.http = &http.Client{Transport: roundTrip(mp)}
			if list, err := c.PaymentsByReference(context.Background(), "abc"); err == nil || list != nil {
				t.Errorf("busca: %v %v", list, err)
			}
			if err := c.CancelPayment(context.Background(), 7); err == nil {
				t.Error("cancelar: sem erro")
			}
			if _, err := c.CreateCardPayment(context.Background(), CardPaymentInput{OrderID: "abc"}); err == nil || errors.Is(err, ErrNotCharged) {
				t.Errorf("cartão: %v (pode ter cobrado)", err)
			}
			if _, err := c.CreatePixPayment(context.Background(), PixPaymentInput{OrderID: "abc"}); err == nil {
				t.Error("pix: sem erro")
			}
		})
	}
}

type roundTrip stub

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
