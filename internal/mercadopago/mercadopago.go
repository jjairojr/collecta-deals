package mercadopago

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/mercadopago/sdk-go/pkg/config"
	"github.com/mercadopago/sdk-go/pkg/mperror"
	"github.com/mercadopago/sdk-go/pkg/payment"
	"github.com/mercadopago/sdk-go/pkg/preference"
	"github.com/mercadopago/sdk-go/pkg/webhook"
)

const (
	CategoryCollectibles = "art"
	categoryOther        = "others"
)

type Item struct {
	ID          string
	Title       string
	Description string
	PictureURL  string
	Category    string
	Qty         int
	UnitBRL     float64
}

type Payer struct {
	Name          string
	Email         string
	Phone         string
	CPF           string
	FirstPurchase bool
	LastPurchase  time.Time
}

type Address struct {
	ZipCode    string
	Street     string
	Number     string
	Complement string
	City       string
	State      string
}

type Method string

const (
	MethodPix  Method = "pix"
	MethodCard Method = "card"
)

type PreferenceInput struct {
	OrderID         string
	Number          int
	Items           []Item
	Payer           Payer
	Address         Address
	DeviceID        string
	ReturnURL       string
	NotificationURL string
	ExpiresAt       time.Time
	Method          Method
	Installments    int
}

type Preference struct {
	ID        string
	InitPoint string
}

type Payment struct {
	ID                int64
	Status            string
	StatusDetail      string
	ExternalReference string
	AmountBRL         float64
	Method            string
	Type              string
	Installments      int
	CreatedAt         time.Time
	// SiteKey é a chave do envio feito pelo formulário do site; vazia nos outros.
	SiteKey string
}

// siteKeyField guarda a chave do envio nos dados extras do pagamento.
const siteKeyField = "site_key"

// PaymentResult é o mínimo de um pagamento achado pela referência do pedido: sem
// comprador, cartão, valor ou meio de pagamento.
type PaymentResult struct {
	ID           int64
	Status       string
	StatusDetail string
	CreatedAt    time.Time
}

type Gateway interface {
	CreatePreference(ctx context.Context, in PreferenceInput) (Preference, error)
	GetPayment(ctx context.Context, id int64) (Payment, error)
	// PaymentsByReference lista os pagamentos cuja referência é exatamente ref.
	PaymentsByReference(ctx context.Context, ref string) ([]PaymentResult, error)
}

// searchLimit é quantos pagamentos (os mais novos) entram numa consulta.
const searchLimit = 50

type Client struct {
	prefs    preference.Client
	payments payment.Client
	// token, http e apiBase servem ao pagamento com cartão no site (card.go).
	token   string
	http    *http.Client
	apiBase string
}

func New(accessToken string) (*Client, error) {
	cfg, err := config.New(accessToken)
	if err != nil {
		return nil, err
	}
	return &Client{prefs: preference.NewClient(cfg), payments: payment.NewClient(cfg), token: accessToken}, nil
}

func (c *Client) CreatePreference(ctx context.Context, in PreferenceInput) (Preference, error) {
	resp, err := c.prefs.Create(ctx, buildRequest(in, time.Now()))
	if err != nil {
		return Preference{}, preferenceError(err)
	}
	// 204, corpo vazio ou null: a biblioteca devolve nil sem erro.
	if resp == nil {
		return Preference{}, errors.New("página de pagamento não criada, resposta vazia do Mercado Pago")
	}
	// Sem o número ou sem o link não há página para abrir: é falha, não um pedido sem link.
	if resp.ID == "" || resp.InitPoint == "" {
		return Preference{}, errors.New("página de pagamento não criada, resposta do Mercado Pago sem número ou sem link")
	}
	return Preference{ID: resp.ID, InitPoint: resp.InitPoint}, nil
}

func buildRequest(in PreferenceInput, from time.Time) preference.Request {
	items := make([]preference.ItemRequest, 0, len(in.Items))
	for _, it := range in.Items {
		category := it.Category
		if category == "" {
			category = categoryOther
		}
		items = append(items, preference.ItemRequest{
			ID:          it.ID,
			Title:       it.Title,
			Description: it.Description,
			PictureURL:  it.PictureURL,
			Quantity:    it.Qty,
			CurrencyID:  "BRL",
			UnitPrice:   it.UnitBRL,
			CategoryID:  category,
		})
	}
	to := in.ExpiresAt
	return preference.Request{
		Items:     items,
		Payer:     payer(in.Payer, in.Address),
		Shipments: shipments(in.Address),
		BackURLs: &preference.BackURLsRequest{
			Success: in.ReturnURL + "?r=success",
			Pending: in.ReturnURL + "?r=pending",
			Failure: in.ReturnURL + "?r=failure",
		},
		AutoReturn:          autoReturn(in.ReturnURL),
		NotificationURL:     in.NotificationURL,
		ExternalReference:   in.OrderID,
		StatementDescriptor: "COLLECTA",
		Expires:             true,
		ExpirationDateFrom:  &from,
		ExpirationDateTo:    &to,
		// O Pix (e o boleto) vencem junto com a reserva: sem isto o QR seguia
		// pagável no prazo padrão do Mercado Pago depois que o estoque já voltou.
		DateOfExpiration: &to,
		PaymentMethods:   paymentMethods(in.Method, in.Installments),
		Metadata:         map[string]any{"order_number": in.Number},
		DeviceID:         in.DeviceID,
	}
}

func payer(p Payer, a Address) *preference.PayerRequest {
	first, last := splitName(p.Name)
	area, number := splitPhone(p.Phone)
	out := &preference.PayerRequest{
		Name:    first,
		Surname: last,
		Email:   p.Email,
		Phone:   &preference.PhoneRequest{AreaCode: area, Number: number},
		Identification: &preference.IdentificationRequest{
			Type:   "CPF",
			Number: p.CPF,
		},
		IsFirstPurchaseOnline: p.FirstPurchase,
	}
	if !p.LastPurchase.IsZero() {
		purchased := p.LastPurchase
		out.LastPurchase = &purchased
	}
	if a.ZipCode != "" {
		out.Address = &preference.AddressRequest{ZipCode: a.ZipCode, StreetName: a.Street, StreetNumber: a.Number}
	}
	return out
}

func shipments(a Address) *preference.ShipmentsRequest {
	if a.ZipCode == "" {
		return nil
	}
	return &preference.ShipmentsRequest{
		ReceiverAddress: &preference.ReceiverAddressRequest{
			ZipCode:      a.ZipCode,
			StreetName:   a.Street,
			StreetNumber: a.Number,
			Apartment:    a.Complement,
			CityName:     a.City,
			StateName:    a.State,
		},
	}
}

func (c *Client) GetPayment(ctx context.Context, id int64) (Payment, error) {
	resp, err := c.payments.Get(ctx, int(id))
	if err != nil {
		return Payment{}, paymentError(id, err)
	}
	if resp == nil {
		return Payment{}, fmt.Errorf("mercadopago payment %d: resposta vazia", id)
	}
	// Sem o número não dá para saber de quem é. Com o erro, o Mercado Pago avisa de novo.
	if resp.ID == 0 {
		return Payment{}, fmt.Errorf("mercadopago payment %d: resposta sem o número do pagamento", id)
	}
	return Payment{
		ID:                int64(resp.ID),
		Status:            resp.Status,
		StatusDetail:      resp.StatusDetail,
		ExternalReference: resp.ExternalReference,
		AmountBRL:         resp.TransactionAmount,
		Method:            resp.PaymentMethodID,
		Type:              resp.PaymentTypeID,
		Installments:      resp.Installments,
		CreatedAt:         resp.DateCreated,
		SiteKey:           siteKey(resp.Metadata),
	}, nil
}

func siteKey(metadata map[string]any) string {
	key, _ := metadata[siteKeyField].(string)
	return key
}

// PaymentsByReference consulta o Mercado Pago sem mudar nada lá. A resposta dele
// traz comprador e cartão; daqui só sai PaymentResult. A referência é conferida de
// novo em cada pagamento: se a busca ignorar o filtro, o que é de outro não entra.
func (c *Client) PaymentsByReference(ctx context.Context, ref string) ([]PaymentResult, error) {
	if ref == "" {
		return nil, errors.New("mercadopago: referência vazia")
	}
	resp, err := c.payments.Search(ctx, payment.SearchRequest{
		Limit:   searchLimit,
		Filters: map[string]string{"external_reference": ref, "sort": "date_created", "criteria": "desc"},
	})
	if err != nil {
		return nil, searchError(err)
	}
	if resp == nil {
		return nil, errors.New("mercadopago: resposta vazia")
	}
	// "Nenhum pagamento" vem com a lista vazia. Sem a lista, não deu para saber.
	if resp.Results == nil {
		return nil, errors.New("mercadopago busca: resposta sem a lista de pagamentos")
	}
	out := make([]PaymentResult, 0, len(resp.Results))
	for _, r := range resp.Results {
		if r.ID == 0 && (r.ExternalReference == ref || r.ExternalReference == "") {
			return nil, errors.New("mercadopago busca: pagamento sem número")
		}
		if r.ExternalReference != ref {
			continue
		}
		out = append(out, PaymentResult{ID: int64(r.ID), Status: r.Status, StatusDetail: r.StatusDetail, CreatedAt: r.DateCreated})
	}
	return out, nil
}

// searchError tira o corpo da resposta do erro: ele pode ter dado do comprador e
// iria para o log.
func searchError(err error) error {
	var api *mperror.ResponseError
	switch {
	case errors.As(err, &api):
		return fmt.Errorf("mercadopago busca: HTTP %d", api.StatusCode)
	case errors.Is(err, context.DeadlineExceeded), errors.Is(err, context.Canceled):
		return fmt.Errorf("mercadopago busca: %w", context.DeadlineExceeded)
	}
	return errors.New("mercadopago busca: falha de rede ou de leitura da resposta")
}

func ValidateSignature(xSignature, xRequestID, dataID, secret string) error {
	return webhook.ValidateSignature(xSignature, xRequestID, dataID, secret)
}

func paymentMethods(method Method, installments int) *preference.PaymentMethodsRequest {
	excluded := []string{"ticket"}
	switch method {
	case MethodPix:
		excluded = append(excluded, "credit_card", "debit_card", "prepaid_card")
		installments = 1
	case MethodCard:
		excluded = append(excluded, "bank_transfer")
	}
	if installments <= 0 {
		installments = 6
	}
	types := make([]preference.ExcludedPaymentTypeRequest, 0, len(excluded))
	for _, id := range excluded {
		types = append(types, preference.ExcludedPaymentTypeRequest{ID: id})
	}
	return &preference.PaymentMethodsRequest{ExcludedPaymentTypes: types, Installments: installments}
}

func autoReturn(returnURL string) string {
	if strings.HasPrefix(returnURL, "https://") {
		return "approved"
	}
	return ""
}

func splitName(full string) (string, string) {
	parts := strings.Fields(full)
	if len(parts) == 0 {
		return "", ""
	}
	if len(parts) == 1 {
		return parts[0], ""
	}
	return parts[0], strings.Join(parts[1:], " ")
}

func splitPhone(digits string) (string, string) {
	if len(digits) < 10 {
		return "", digits
	}
	return digits[:2], digits[2:]
}
