package mercadopago

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/mercadopago/sdk-go/pkg/config"
	"github.com/mercadopago/sdk-go/pkg/payment"
	"github.com/mercadopago/sdk-go/pkg/preference"
	"github.com/mercadopago/sdk-go/pkg/webhook"

	"opdeals/internal/netfail"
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

func siteKey(metadata map[string]any) string {
	key, _ := metadata[siteKeyField].(string)
	return key
}

// PaymentsByReference consulta o Mercado Pago sem mudar nada lá, com GET direto (G1325),
// como GetPayment: a biblioteca decodificava a resposta inteira num tipo fixo, e um campo
// que a loja nem usa, com outro tipo, derrubava a busca toda. A resposta traz comprador e
// cartão; daqui só sai PaymentResult. A referência é conferida de novo em cada pagamento:
// se a busca ignorar o filtro, o que é de outro não entra.
func (c *Client) PaymentsByReference(ctx context.Context, ref string) ([]PaymentResult, error) {
	if ref == "" {
		return nil, errors.New("mercadopago: referência vazia")
	}
	query := url.Values{}
	query.Set("external_reference", ref)
	query.Set("sort", "date_created")
	query.Set("criteria", "desc")
	query.Set("limit", strconv.Itoa(searchLimit))
	query.Set("offset", "0")
	status, raw, err := c.getDirect(ctx, "/v1/payments/search", query)
	if err != nil {
		return nil, searchError(err)
	}
	if status < 200 || status > 299 {
		return nil, fmt.Errorf("mercadopago busca: HTTP %d", status)
	}
	if body := bytes.TrimSpace(raw); len(body) == 0 || string(body) == "null" {
		return nil, errors.New("mercadopago: resposta vazia")
	}
	var reply struct {
		Results *[]json.RawMessage `json:"results"`
	}
	if err := json.Unmarshal(raw, &reply); err != nil {
		return nil, searchUnreadable(err)
	}
	// "Nenhum pagamento" vem com a lista vazia. Sem a lista, não deu para saber.
	if reply.Results == nil {
		return nil, errors.New("mercadopago busca: resposta sem a lista de pagamentos")
	}
	out := make([]PaymentResult, 0, len(*reply.Results))
	for _, item := range *reply.Results {
		r, err := searchItem(item)
		// Pagamento de outra referência não entra, nem quando um campo dele veio torto.
		if err != nil && r.ExternalReference != "" && r.ExternalReference != ref {
			continue
		}
		if err != nil {
			return nil, err
		}
		if r.ID == 0 && (r.ExternalReference == ref || r.ExternalReference == "") {
			return nil, errors.New("mercadopago busca: pagamento sem número")
		}
		if r.ExternalReference != ref {
			continue
		}
		out = append(out, PaymentResult{ID: r.ID, Status: r.Status, StatusDetail: r.StatusDetail, CreatedAt: createdAt(r.DateCreated)})
	}
	return out, nil
}

// searchReply são só os campos de cada pagamento da busca que a loja usa.
type searchReply struct {
	ID                int64           `json:"id"`
	Status            string          `json:"status"`
	StatusDetail      string          `json:"status_detail"`
	ExternalReference string          `json:"external_reference"`
	DateCreated       json.RawMessage `json:"date_created"`
}

// searchItem lê um pagamento da lista. Com erro, o que deu para ler volta junto: a
// referência diz se o pagamento é deste pedido.
func searchItem(raw json.RawMessage) (searchReply, error) {
	var r searchReply
	if bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
		return r, nil
	}
	if err := json.Unmarshal(raw, &r); err != nil {
		return r, searchUnreadable(err)
	}
	return r, nil
}

// searchUnreadable diz qual campo veio com outro tipo, sem o valor.
func searchUnreadable(err error) error {
	var field *json.UnmarshalTypeError
	if errors.As(err, &field) && field.Field != "" {
		return fmt.Errorf("mercadopago busca: resposta ilegível no campo %s", field.Field)
	}
	return fmt.Errorf("mercadopago busca: %s", netfail.Kind(err))
}

// searchError tira o corpo da resposta e o endereço do erro: eles podem ter dado do
// comprador e iriam para o log.
func searchError(err error) error {
	switch {
	case errors.Is(err, errBadAddress):
		return errors.New("mercadopago busca: endereço inválido")
	case errors.Is(err, context.DeadlineExceeded), errors.Is(err, context.Canceled):
		return fmt.Errorf("mercadopago busca: %w", context.DeadlineExceeded)
	}
	var timeout interface{ Timeout() bool }
	if errors.As(err, &timeout) && timeout.Timeout() {
		return fmt.Errorf("mercadopago busca: %w", context.DeadlineExceeded)
	}
	return fmt.Errorf("mercadopago busca: %s", netfail.Kind(err))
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
