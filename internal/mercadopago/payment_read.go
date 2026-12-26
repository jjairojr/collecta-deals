package mercadopago

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"opdeals/internal/netfail"
)

// paymentReadTimeout vale quando quem chama não põe limite: o mesmo teto da biblioteca.
const paymentReadTimeout = 10 * time.Second

// paymentReply são só os campos do pagamento que a loja usa (P0 do pedido #164).
//
// Antes, GetPayment lia pela biblioteca do Mercado Pago, que decodifica a resposta
// inteira num tipo fixo: comprador, cartão, banco do Pix, taxas. Um campo que a loja nem
// usa, vindo com outro tipo, derrubava a leitura toda com "resposta ilegível", e o Pix
// aprovado ficava sem baixa. A biblioteca já quebrou assim antes (sdk-go #38, #40, #61,
// #72, #131). Aqui o resto da resposta é ignorado: campo que não está nesta lista não
// derruba mais a leitura.
type paymentReply struct {
	ID                int64           `json:"id"`
	Status            string          `json:"status"`
	StatusDetail      string          `json:"status_detail"`
	ExternalReference string          `json:"external_reference"`
	TransactionAmount float64         `json:"transaction_amount"`
	PaymentMethodID   string          `json:"payment_method_id"`
	PaymentTypeID     string          `json:"payment_type_id"`
	Installments      int             `json:"installments"`
	DateCreated       json.RawMessage `json:"date_created"`
	Metadata          json.RawMessage `json:"metadata"`
}

// GetPayment faz GET /v1/payments/{id} direto, como o Pix e o cartão do site já fazem.
// Os erros seguem os de antes: "HTTP n", "resposta vazia", "resposta sem o número do
// pagamento" e o tipo de falha de rede. Nenhum traz o corpo da resposta, que tem dado
// do comprador.
func (c *Client) GetPayment(ctx context.Context, id int64) (Payment, error) {
	base := c.apiBase
	if base == "" {
		base = APIBase
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+"/v1/payments/"+strconv.FormatInt(id, 10), nil)
	if err != nil {
		return Payment{}, fmt.Errorf("mercadopago payment %d: endereço inválido", id)
	}
	req.Header.Set("Authorization", "Bearer "+c.token)
	req.Header.Set("Accept", "application/json")
	httpClient := c.http
	if httpClient == nil {
		httpClient = &http.Client{Timeout: paymentReadTimeout}
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		// O url.Error traz o endereço; só o motivo vai adiante.
		var call *url.Error
		if errors.As(err, &call) {
			err = call.Err
		}
		return Payment{}, paymentError(id, err)
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return Payment{}, paymentError(id, err)
	}
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return Payment{}, fmt.Errorf("mercadopago payment %d: HTTP %d", id, resp.StatusCode)
	}
	if body := bytes.TrimSpace(raw); len(body) == 0 || string(body) == "null" {
		return Payment{}, fmt.Errorf("mercadopago payment %d: resposta vazia", id)
	}
	var out paymentReply
	if err := json.Unmarshal(raw, &out); err != nil {
		return Payment{}, unreadable(id, err)
	}
	// Sem o número não dá para saber de quem é. Com o erro, o Mercado Pago avisa de novo.
	if out.ID == 0 {
		return Payment{}, fmt.Errorf("mercadopago payment %d: resposta sem o número do pagamento", id)
	}
	return Payment{
		ID:                out.ID,
		Status:            out.Status,
		StatusDetail:      out.StatusDetail,
		ExternalReference: out.ExternalReference,
		AmountBRL:         out.TransactionAmount,
		Method:            out.PaymentMethodID,
		Type:              out.PaymentTypeID,
		Installments:      out.Installments,
		CreatedAt:         createdAt(out.DateCreated),
		SiteKey:           siteKey(metadataOf(out.Metadata)),
	}, nil
}

// unreadable diz qual campo veio com outro tipo, sem o valor: da próxima vez o log mostra
// o campo, e não só "resposta ilegível".
func unreadable(id int64, err error) error {
	var field *json.UnmarshalTypeError
	if errors.As(err, &field) && field.Field != "" {
		return fmt.Errorf("mercadopago payment %d: resposta ilegível no campo %s", id, field.Field)
	}
	return fmt.Errorf("mercadopago payment %d: %s", id, netfail.Kind(err))
}

// createdAt e metadataOf não derrubam a leitura: a hora só ordena as tentativas e a
// chave do site, quando falta, deixa o pagamento como da página do Mercado Pago.
func createdAt(raw json.RawMessage) time.Time {
	var at time.Time
	if json.Unmarshal(raw, &at) != nil {
		return time.Time{}
	}
	return at
}

func metadataOf(raw json.RawMessage) map[string]any {
	var m map[string]any
	if json.Unmarshal(raw, &m) != nil {
		return nil
	}
	return m
}
