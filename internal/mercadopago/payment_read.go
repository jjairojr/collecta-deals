package mercadopago

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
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

// createdReply é a resposta do POST /v1/payments (Pix e cartão do site): os campos de
// paymentReply, o QR do Pix e o desafio do cartão (G1325). Como na leitura, o resto da
// resposta é ignorado e não derruba mais a criação do pagamento.
type createdReply struct {
	paymentReply
	PointOfInteraction struct {
		TransactionData struct {
			QRCode       string `json:"qr_code"`
			QRCodeBase64 string `json:"qr_code_base64"`
		} `json:"transaction_data"`
	} `json:"point_of_interaction"`
	ThreeDSInfo struct {
		ExternalResourceURL string `json:"external_resource_url"`
		Creq                string `json:"creq"`
	} `json:"three_ds_info"`
}

// payment devolve o pagamento da resposta, com a hora e a chave do site lidas sem derrubar.
func (r paymentReply) payment() Payment {
	return Payment{
		ID:                r.ID,
		Status:            r.Status,
		StatusDetail:      r.StatusDetail,
		ExternalReference: r.ExternalReference,
		AmountBRL:         r.TransactionAmount,
		Method:            r.PaymentMethodID,
		Type:              r.PaymentTypeID,
		Installments:      r.Installments,
		CreatedAt:         createdAt(r.DateCreated),
		SiteKey:           siteKey(metadataOf(r.Metadata)),
	}
}

// decodeCreated lê a resposta do POST. O erro diz o campo torto, sem o valor; sem campo,
// só "resposta ilegível", como antes.
func decodeCreated(raw []byte, prefix string) (createdReply, error) {
	var out createdReply
	if err := json.Unmarshal(raw, &out); err != nil {
		var field *json.UnmarshalTypeError
		if errors.As(err, &field) && field.Field != "" {
			// O campo de paymentReply sai com o nome do JSON, sem o nome do tipo.
			name := strings.TrimPrefix(field.Field, "paymentReply.")
			return createdReply{}, fmt.Errorf("%s: resposta ilegível no campo %s", prefix, name)
		}
		return createdReply{}, fmt.Errorf("%s: resposta ilegível", prefix)
	}
	return out, nil
}

// GetPayment faz GET /v1/payments/{id} direto (getDirect), como o Pix e o cartão do site já
// fazem. Os erros seguem os de antes: "HTTP n", "resposta vazia", "resposta sem o número
// do pagamento", "resposta de outro pagamento" e o tipo de falha de rede. Nenhum traz o
// corpo da resposta, que tem dado do comprador.
func (c *Client) GetPayment(ctx context.Context, id int64) (Payment, error) {
	status, raw, err := c.getDirect(ctx, "/v1/payments/"+strconv.FormatInt(id, 10), nil)
	if errors.Is(err, errBadAddress) {
		return Payment{}, fmt.Errorf("mercadopago payment %d: endereço inválido", id)
	}
	if err != nil {
		return Payment{}, paymentError(id, err)
	}
	if status < 200 || status > 299 {
		return Payment{}, fmt.Errorf("mercadopago payment %d: HTTP %d", id, status)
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
	// G1327: a resposta tem de ser do pagamento pedido. Outro número não vale, nem para a
	// baixa nem para o JÁ PAGUEI: quem chama recebe erro e pergunta de novo depois.
	if out.ID != id {
		return Payment{}, fmt.Errorf("mercadopago payment %d: resposta de outro pagamento", id)
	}
	return out.payment(), nil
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
