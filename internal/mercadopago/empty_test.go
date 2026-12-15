package mercadopago

import (
	"context"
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
