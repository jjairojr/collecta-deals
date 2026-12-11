package mercadopago

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptrace"
	"strings"
	"time"

	"github.com/mercadopago/sdk-go/pkg/payment"
)

// APIBase é a API do Mercado Pago; os testes trocam por um servidor local.
const APIBase = "https://api.mercadopago.com"

// CardPaymentInput é o pagamento com cartão feito no próprio site (Card Payment
// Brick): o cartão vira token no navegador e só o token chega aqui.
type CardPaymentInput struct {
	OrderID         string
	Number          int
	AmountBRL       float64
	Token           string
	PaymentMethodID string
	IssuerID        string
	Installments    int
	// DocType e DocNumber são do titular do cartão, digitados no formulário; sem
	// eles vale o CPF do comprador.
	DocType         string
	DocNumber       string
	Items           []Item
	Payer           Payer
	Address         Address
	DeviceID        string
	IPAddress       string
	NotificationURL string
	// IdempotencyKey é a mesma para o mesmo toque em pagar e evita cobrar duas vezes.
	IdempotencyKey string
}

// CardPayment é a resposta do Mercado Pago, com o desafio 3DS quando o banco pede.
type CardPayment struct {
	Payment
	ChallengeURL  string
	ChallengeCreq string
}

// CardGateway cria pagamentos com cartão pela API (checkout transparente).
type CardGateway interface {
	CreateCardPayment(ctx context.Context, in CardPaymentInput) (CardPayment, error)
}

// ErrNotCharged acompanha o erro de um envio que com certeza não cobrou: não saiu daqui
// ou foi recusado antes de virar pagamento. Erro sem ele pode ter cobrado.
var ErrNotCharged = errors.New("nada foi cobrado")

// ErrCardRequest é recusa do pedido de pagamento pelo Mercado Pago antes de
// analisar o cartão (token vencido, dado inválido): o cliente pode tentar de novo.
var ErrCardRequest = fmt.Errorf("mercadopago: pagamento recusado na validação: %w", ErrNotCharged)

// refusal diz se a resposta do Mercado Pago é recusa antes de cobrar. Fica de fora o que
// não garante isso: demora (408), envio repetido ainda em andamento (409, 423, 425) e erro
// do lado dele (500 para cima).
func refusal(status int) error {
	switch status {
	case http.StatusRequestTimeout, http.StatusConflict, http.StatusLocked, http.StatusTooEarly:
		return nil
	case http.StatusUnauthorized, http.StatusForbidden, http.StatusTooManyRequests:
		return ErrNotCharged // recusa da loja, não do que o cliente digitou
	}
	if status >= 400 && status < 500 {
		return ErrCardRequest
	}
	return nil
}

func cardRequest(in CardPaymentInput) payment.Request {
	first, last := splitName(in.Payer.Name)
	area, number := splitPhone(in.Payer.Phone)
	docType, doc := in.DocType, in.DocNumber
	if doc == "" {
		docType, doc = "CPF", in.Payer.CPF
	}
	if docType == "" {
		docType = "CPF"
	}
	items := make([]payment.ItemRequest, 0, len(in.Items))
	for _, it := range in.Items {
		category := it.Category
		if category == "" {
			category = categoryOther
		}
		items = append(items, payment.ItemRequest{
			ID:          it.ID,
			Title:       it.Title,
			Description: it.Description,
			PictureURL:  it.PictureURL,
			CategoryID:  category,
			Quantity:    it.Qty,
			UnitPrice:   it.UnitBRL,
		})
	}
	extra := &payment.AdditionalInfoPayerRequest{
		FirstName:             first,
		LastName:              last,
		Phone:                 &payment.AdditionalInfoPayerPhoneRequest{AreaCode: area, Number: number},
		IsFirstPurchaseOnline: in.Payer.FirstPurchase,
	}
	if !in.Payer.LastPurchase.IsZero() {
		purchased := in.Payer.LastPurchase
		extra.LastPurchase = &purchased
	}
	info := &payment.AdditionalInfoRequest{Items: items, Payer: extra, IPAddress: in.IPAddress}
	if a := in.Address; a.ZipCode != "" {
		extra.Address = &payment.AdditionalInfoPayerAddressRequest{ZipCode: a.ZipCode, StreetName: a.Street, StreetNumber: a.Number}
		info.Shipments = &payment.ShipmentsRequest{ReceiverAddress: &payment.ReceiverAddressRequest{
			ZipCode:      a.ZipCode,
			StreetName:   a.Street,
			StreetNumber: a.Number,
			Apartment:    a.Complement,
			CityName:     a.City,
			StateName:    a.State,
		}}
	}
	return payment.Request{
		TransactionAmount: in.AmountBRL,
		Token:             in.Token,
		Description:       fmt.Sprintf("Pedido #%d Collecta", in.Number),
		Installments:      in.Installments,
		PaymentMethodID:   in.PaymentMethodID,
		IssuerID:          in.IssuerID,
		Payer: &payment.PayerRequest{
			Email:          in.Payer.Email,
			FirstName:      first,
			LastName:       last,
			Identification: &payment.IdentificationRequest{Type: docType, Number: doc},
		},
		AdditionalInfo:      info,
		ExternalReference:   in.OrderID,
		NotificationURL:     in.NotificationURL,
		StatementDescriptor: "COLLECTA",
		// O banco pode pedir a confirmação (3DS); o desafio abre no próprio site.
		ThreeDSecureMode: "optional",
		Metadata:         map[string]any{"order_number": in.Number, "checkout": "site", siteKeyField: in.IdempotencyKey},
	}
}

// CreateCardPayment chama POST /v1/payments direto: o SDK não manda o
// X-meli-session-id (o device_id do script de segurança), que o antifraude lê.
func (c *Client) CreateCardPayment(ctx context.Context, in CardPaymentInput) (CardPayment, error) {
	body, err := json.Marshal(cardRequest(in))
	if err != nil {
		return CardPayment{}, err
	}
	base := c.apiBase
	if base == "" {
		base = APIBase
	}
	// Sem conexão aberta, o pedido não saiu daqui.
	connected := false
	ctx = httptrace.WithClientTrace(ctx, &httptrace.ClientTrace{GotConn: func(httptrace.GotConnInfo) { connected = true }})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/v1/payments", bytes.NewReader(body))
	if err != nil {
		return CardPayment{}, err
	}
	req.Header.Set("Authorization", "Bearer "+c.token)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	if in.IdempotencyKey != "" {
		req.Header.Set("X-Idempotency-Key", in.IdempotencyKey)
	}
	if in.DeviceID != "" {
		req.Header.Set("X-meli-session-id", in.DeviceID)
	}
	httpClient := c.http
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 40 * time.Second}
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		if !connected {
			return CardPayment{}, fmt.Errorf("mercadopago pagamento: sem conexão: %w", ErrNotCharged)
		}
		return CardPayment{}, errors.New("mercadopago pagamento: falha de rede")
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return CardPayment{}, errors.New("mercadopago pagamento: falha ao ler a resposta")
	}
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		// O corpo pode ter dado do comprador: só o código e a causa vão adiante.
		if refused := refusal(resp.StatusCode); refused != nil {
			return CardPayment{}, fmt.Errorf("%w: HTTP %d %s", refused, resp.StatusCode, causeOf(raw))
		}
		return CardPayment{}, fmt.Errorf("mercadopago pagamento: HTTP %d %s", resp.StatusCode, causeOf(raw))
	}
	var out payment.Response
	if err := json.Unmarshal(raw, &out); err != nil {
		return CardPayment{}, errors.New("mercadopago pagamento: resposta ilegível")
	}
	if out.ID == 0 || out.Status == "" {
		return CardPayment{}, errors.New("mercadopago pagamento: resposta sem pagamento")
	}
	return CardPayment{
		Payment: Payment{
			ID:                int64(out.ID),
			Status:            out.Status,
			StatusDetail:      out.StatusDetail,
			ExternalReference: out.ExternalReference,
			AmountBRL:         out.TransactionAmount,
			Method:            out.PaymentMethodID,
			Type:              out.PaymentTypeID,
			Installments:      out.Installments,
			CreatedAt:         out.DateCreated,
			SiteKey:           siteKey(out.Metadata),
		},
		ChallengeURL:  out.ThreeDSInfo.ExternalResourceURL,
		ChallengeCreq: out.ThreeDSInfo.Creq,
	}, nil
}

// causeOf tira do erro do Mercado Pago só os códigos da causa, sem eco do pedido.
func causeOf(raw []byte) string {
	var body struct {
		Message string `json:"message"`
		Cause   []struct {
			Code any `json:"code"`
		} `json:"cause"`
	}
	if json.Unmarshal(raw, &body) != nil {
		return ""
	}
	codes := make([]string, 0, len(body.Cause))
	for _, c := range body.Cause {
		codes = append(codes, fmt.Sprint(c.Code))
	}
	msg := body.Message
	if len(msg) > 120 {
		msg = msg[:120]
	}
	return strings.TrimSpace(msg + " " + strings.Join(codes, ","))
}
