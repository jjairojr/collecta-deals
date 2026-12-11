package mercadopago

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/mercadopago/sdk-go/pkg/payment"
)

const pixTimeLayout = "2006-01-02T15:04:05.000-07:00"

var pixCauseRe = regexp.MustCompile(`^\d{1,8}$`)

type PixPaymentInput struct {
	OrderID         string
	Number          int
	AmountBRL       float64
	Items           []Item
	Payer           Payer
	Address         Address
	DeviceID        string
	NotificationURL string
	ExpiresAt       time.Time
	IdempotencyKey  string
}

type PixPayment struct {
	Payment
	Code     string
	QRBase64 string
}

type PixGateway interface {
	CreatePixPayment(ctx context.Context, in PixPaymentInput) (PixPayment, error)
}

type pixRequest struct {
	payment.Request
	DateOfExpiration string `json:"date_of_expiration"`
}

func buildPixRequest(in PixPaymentInput) pixRequest {
	req := cardRequest(CardPaymentInput{
		OrderID:         in.OrderID,
		Number:          in.Number,
		AmountBRL:       in.AmountBRL,
		PaymentMethodID: string(MethodPix),
		Items:           in.Items,
		Payer:           in.Payer,
		Address:         in.Address,
		NotificationURL: in.NotificationURL,
	})
	req.ThreeDSecureMode = ""
	req.StatementDescriptor = ""
	return pixRequest{Request: req, DateOfExpiration: in.ExpiresAt.Format(pixTimeLayout)}
}

func (c *Client) CreatePixPayment(ctx context.Context, in PixPaymentInput) (PixPayment, error) {
	body, err := json.Marshal(buildPixRequest(in))
	if err != nil {
		return PixPayment{}, errors.New("mercadopago pix: dados inválidos")
	}
	base := c.apiBase
	if base == "" {
		base = APIBase
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/v1/payments", bytes.NewReader(body))
	if err != nil {
		return PixPayment{}, errors.New("mercadopago pix: endereço inválido")
	}
	req.Header.Set("Authorization", "Bearer "+c.token)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("X-Idempotency-Key", in.IdempotencyKey)
	if in.DeviceID != "" {
		req.Header.Set("X-meli-session-id", in.DeviceID)
	}
	httpClient := c.http
	if httpClient == nil {
		httpClient = &http.Client{}
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		return PixPayment{}, errors.New("mercadopago pix: falha de rede")
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return PixPayment{}, errors.New("mercadopago pix: falha ao ler a resposta")
	}
	if resp.StatusCode >= 400 {
		return PixPayment{}, fmt.Errorf("mercadopago pix: HTTP %d, causa %q", resp.StatusCode, pixCauses(raw))
	}
	var out payment.Response
	if err := json.Unmarshal(raw, &out); err != nil {
		return PixPayment{}, errors.New("mercadopago pix: resposta ilegível")
	}
	data := out.PointOfInteraction.TransactionData
	switch {
	case out.ID == 0 || out.Status != "pending":
		return PixPayment{}, fmt.Errorf("mercadopago pix: pagamento %d não ficou pendente", out.ID)
	case data.QRCode == "" || data.QRCodeBase64 == "":
		return PixPayment{}, fmt.Errorf("mercadopago pix: pagamento %d sem QR", out.ID)
	case out.ExternalReference != in.OrderID || math.Abs(out.TransactionAmount-in.AmountBRL) >= 0.01:
		return PixPayment{}, fmt.Errorf("mercadopago pix: pagamento %d não confere com o pedido", out.ID)
	}
	return PixPayment{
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
		},
		Code:     data.QRCode,
		QRBase64: data.QRCodeBase64,
	}, nil
}

func pixCauses(raw []byte) string {
	var body struct {
		Cause []struct {
			Code any `json:"code"`
		} `json:"cause"`
	}
	if json.Unmarshal(raw, &body) != nil {
		return ""
	}
	codes := make([]string, 0, len(body.Cause))
	for _, c := range body.Cause {
		if code := fmt.Sprint(c.Code); pixCauseRe.MatchString(code) {
			codes = append(codes, code)
		}
	}
	return strings.Join(codes, ",")
}
