package mercadopago

import (
	"context"
	"errors"
	"fmt"

	"github.com/mercadopago/sdk-go/pkg/mperror"
)

// PaymentCanceler cancela no Mercado Pago um pagamento ainda pendente: o QR do Pix
// deixa de valer na hora. Pagamento aprovado o Mercado Pago não cancela.
type PaymentCanceler interface {
	CancelPayment(ctx context.Context, id int64) error
}

// CancelPayment faz PUT /v1/payments/{id} com status cancelled, uma vez só.
func (c *Client) CancelPayment(ctx context.Context, id int64) error {
	resp, err := c.payments.Cancel(ctx, int(id))
	if err != nil {
		return cancelError(id, err)
	}
	if resp == nil {
		return fmt.Errorf("mercadopago cancelar %d: resposta vazia", id)
	}
	if resp.Status != "cancelled" {
		return fmt.Errorf("mercadopago cancelar %d: ficou %s", id, resp.Status)
	}
	return nil
}

// cancelError tira o corpo da resposta do erro, como searchError: ele pode ter dado do
// comprador e iria para o log e para as notas do pedido.
func cancelError(id int64, err error) error {
	var api *mperror.ResponseError
	switch {
	case errors.As(err, &api):
		return fmt.Errorf("mercadopago cancelar %d: HTTP %d", id, api.StatusCode)
	case errors.Is(err, context.DeadlineExceeded), errors.Is(err, context.Canceled):
		return fmt.Errorf("mercadopago cancelar %d: sem resposta a tempo", id)
	}
	return fmt.Errorf("mercadopago cancelar %d: falha de rede ou de leitura da resposta", id)
}
