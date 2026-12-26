package mercadopago

import (
	"context"
	"testing"

	"github.com/mercadopago/sdk-go/pkg/config"
	"github.com/mercadopago/sdk-go/pkg/preference"
)

// G759: resposta de sucesso com conteúdo, mas sem o número do pagamento.

func TestCreatePreferenceWithoutIDOrLink(t *testing.T) {
	for name, tc := range map[string]struct {
		body string
		ok   bool
	}{
		"{}":           {`{}`, false},
		"sem número":   {`{"init_point":"https://mp.example/1"}`, false},
		"sem link":     {`{"id":"pref-1"}`, false},
		"link vazio":   {`{"id":"pref-1","init_point":""}`, false},
		"número vazio": {`{"id":"","init_point":"https://mp.example/1"}`, false},
		"completa":     {`{"id":"pref-1","init_point":"https://mp.example/1"}`, true},
	} {
		t.Run(name, func(t *testing.T) {
			cfg, err := config.New("TEST-token", config.WithHTTPClient(reply(201, tc.body)))
			if err != nil {
				t.Fatal(err)
			}
			pref, err := (&Client{prefs: preference.NewClient(cfg)}).CreatePreference(context.Background(), PreferenceInput{OrderID: "abc"})
			if tc.ok {
				if err != nil || pref != (Preference{ID: "pref-1", InitPoint: "https://mp.example/1"}) {
					t.Fatalf("%+v %v", pref, err)
				}
				return
			}
			sameError(t, err, "página de pagamento não criada, resposta do Mercado Pago sem número ou sem link")
			if pref != (Preference{}) {
				t.Errorf("%+v", pref)
			}
		})
	}
}

func TestGetPaymentWithoutID(t *testing.T) {
	for _, body := range []string{`{}`, `{"id":0}`, `{"id":null,"status":"approved","external_reference":"abc","transaction_amount":10}`} {
		pay, err := clientWith(t, reply(200, body)).GetPayment(context.Background(), 7)
		sameError(t, err, "mercadopago payment 7: resposta sem o número do pagamento")
		if pay != (Payment{}) {
			t.Errorf("%s: %+v", body, pay)
		}
	}
	// Pagamento que não é de pedido do site tem número e não tem referência: não é falha.
	if pay, err := clientWith(t, reply(200, `{"id":7,"status":"approved"}`)).GetPayment(context.Background(), 7); err != nil || pay.ID != 7 {
		t.Errorf("%+v %v", pay, err)
	}
}

func TestPaymentsByReferenceWithoutListOrID(t *testing.T) {
	const noList, noID = "mercadopago busca: resposta sem a lista de pagamentos", "mercadopago busca: pagamento sem número"
	for name, tc := range map[string]struct {
		body string
		want string
		n    int
	}{
		"{}":                            {`{}`, noList, 0},
		"só a paginação":                {`{"paging":{"total":0,"limit":50,"offset":0}}`, noList, 0},
		"lista null":                    {`{"results":null}`, noList, 0},
		"pagamento {}":                  {`{"results":[{}]}`, noID, 0},
		"deste, sem número":             {`{"results":[{"id":8,"external_reference":"abc"},{"status":"approved","external_reference":"abc"}]}`, noID, 0},
		"de outro, sem número":          {`{"results":[{"status":"approved","external_reference":"de-outro"}]}`, "", 0},
		"nenhum pagamento":              {`{"paging":{"total":0,"limit":50,"offset":0},"results":[]}`, "", 0},
		"só a lista vazia":              {`{"results":[]}`, "", 0},
		"de outro sem número e o nosso": {`{"results":[{"status":"approved","external_reference":"de-outro"},{"id":8,"status":"pending","external_reference":"abc"}]}`, "", 1},
		"um pagamento":                  {`{"results":[{"id":8,"status":"pending","external_reference":"abc"}]}`, "", 1},
	} {
		t.Run(name, func(t *testing.T) {
			list, err := clientWith(t, reply(200, tc.body)).PaymentsByReference(context.Background(), "abc")
			if tc.want != "" {
				sameError(t, err, tc.want)
				if list != nil {
					t.Errorf("%+v", list)
				}
				return
			}
			if err != nil || list == nil || len(list) != tc.n {
				t.Errorf("%+v %v", list, err)
			}
		})
	}
}
