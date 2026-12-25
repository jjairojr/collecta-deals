package api

import (
	"context"
	"errors"
	"strings"
	"testing"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// G889, parte 2: um panic no cancelamento do Pix em segundo plano vai ao registro só
// com a marca fixa e o tipo do valor, nunca com o valor (que pode trazer dado do
// pagamento). Os valores abaixo são inventados.

const pixPanicSecret = "tok-inventado-4111111111111111"

type pixCancelState struct{ Token string }

// panicRefGW faz a busca pela referência entrar em panic com o valor dado.
type panicRefGW struct {
	*cancelRecGW
	value any
}

func (g *panicRefGW) PaymentsByReference(ctx context.Context, ref string) ([]mercadopago.PaymentResult, error) {
	panic(g.value)
}

func TestG889PixCancelPanicLogsOnlyTypeAndMark(t *testing.T) {
	cases := []struct {
		name  string
		value any
		typ   string
	}{
		{"texto", "cobrança " + pixPanicSecret, "string"},
		{"erro", errors.New("cobrança " + pixPanicSecret), "*errors.errorString"},
		{"struct", pixCancelState{Token: pixPanicSecret}, "api.pixCancelState"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f, gw := cancelServer(t)
			f.s.Checkout.Gateway = &panicRefGW{cancelRecGW: gw, value: c.value}
			o := orders.Order{ID: "pedido-inventado", Number: 4242, Status: orders.StatusCancelled}
			out := logOf(t, func() {
				f.s.cancelPixLater(context.Background(), o)
				// O onPanic roda depois do Done do pixCancels: espera o Drain inteiro.
				f.s.background.Wait()
			})
			want := "[CHECKOUT] pedido #4242: cancelar o Pix no Mercado Pago: erro interno: panic_cancelar_pix (" + c.typ + ")"
			if !strings.Contains(out, want) {
				t.Fatalf("registro sem a linha %q:\n%s", want, out)
			}
			for _, leak := range []string{pixPanicSecret, "4111", "cobrança"} {
				if strings.Contains(out, leak) {
					t.Fatalf("registro com o valor do panic (%q):\n%s", leak, out)
				}
			}
		})
	}
}
