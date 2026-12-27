package shipping

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strings"
	"time"
)

type Product struct {
	ID             string  `json:"id"`
	Width          int     `json:"width"`
	Height         int     `json:"height"`
	Length         int     `json:"length"`
	Weight         float64 `json:"weight"`
	InsuranceValue float64 `json:"insurance_value"`
	Quantity       int     `json:"quantity"`
}

type Service struct {
	ID           int     `json:"serviceID"`
	Name         string  `json:"name"`
	Company      string  `json:"company"`
	PriceBRL     float64 `json:"priceBRL"`
	DeliveryDays int     `json:"deliveryDays"`
	// QuotedBRL is what the carrier charges when the store pays the freight and
	// PriceBRL shows 0 to the buyer; empty otherwise.
	QuotedBRL float64 `json:"quotedBRL,omitempty"`
}

// PACServiceID is Correios PAC in Melhor Envio's numbering.
const PACServiceID = 1

// ErrCEP é a transportadora dizendo que o CEP de destino não existe: ela respondeu,
// então não é falha dela.
var ErrCEP = errors.New("cep recusado pela transportadora")

// ErrServicesFailed é a transportadora respondendo 200 com todos os serviços em erro,
// e pelo menos um erro que não é recusa do trecho nem do tamanho do pacote, como
// "temporariamente indisponível" (G1275). É falha nossa, não do CEP: quem chama trata
// como transportadora fora (carriersFailed), e o site oferece tentar de novo.
var ErrServicesFailed = errors.New("todos os serviços em erro")

// Quoter devolve lista vazia, sem erro, quando a transportadora respondeu e não entrega
// no CEP. Erro, menos ErrCEP, é não ter tido resposta que sirva.
type Quoter interface {
	Quote(ctx context.Context, fromCEP, toCEP string, products []Product) ([]Service, error)
}

const (
	PickupServiceID = -1
	JoinServiceID   = -2
	// VaultServiceID é "Guardar no meu cofre" (lote 258): sem frete agora, as cartas
	// ficam na loja até o cliente pedir o envio.
	VaultServiceID = -3
)

func Pickup() Service {
	return Service{ID: PickupServiceID, Name: "Retirar em mãos", Company: "Goiânia", PriceBRL: 0}
}

func Join() Service {
	return Service{ID: JoinServiceID, Name: "Juntar com outro pedido", Company: "Collecta", PriceBRL: 0}
}

func Vault() Service {
	return Service{ID: VaultServiceID, Name: "Guardar no meu cofre", Company: "Collecta", PriceBRL: 0}
}

const (
	ProductionBase = "https://melhorenvio.com.br"
	SandboxBase    = "https://sandbox.melhorenvio.com.br"
	services       = "1,2,17,3"
)

type MelhorEnvio struct {
	base      string
	token     string
	userAgent string
	http      *http.Client
}

func NewMelhorEnvio(base, token, contactEmail string) *MelhorEnvio {
	return &MelhorEnvio{
		base:      base,
		token:     token,
		userAgent: "Collecta (" + contactEmail + ")",
		http:      &http.Client{Timeout: 20 * time.Second},
	}
}

type calculateRequest struct {
	From     postal     `json:"from"`
	To       postal     `json:"to"`
	Products []Product  `json:"products"`
	Options  quoteFlags `json:"options"`
	Services string     `json:"services"`
}

type postal struct {
	PostalCode string `json:"postal_code"`
}

type quoteFlags struct {
	Receipt bool `json:"receipt"`
	OwnHand bool `json:"own_hand"`
}

type calculateResponse struct {
	ID           int         `json:"id"`
	Name         string      `json:"name"`
	Price        json.Number `json:"price"`
	CustomPrice  json.Number `json:"custom_price"`
	DeliveryTime int         `json:"delivery_time"`
	Error        string      `json:"error"`
	Company      struct {
		Name string `json:"name"`
	} `json:"company"`
}

func (m *MelhorEnvio) Quote(ctx context.Context, fromCEP, toCEP string, products []Product) ([]Service, error) {
	body, err := json.Marshal(calculateRequest{
		From:     postal{PostalCode: fromCEP},
		To:       postal{PostalCode: toCEP},
		Products: products,
		Services: services,
	})
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, m.base+"/api/v2/me/shipment/calculate", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+m.token)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", m.userAgent)
	resp, err := m.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("melhor envio: %w", err)
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode == http.StatusUnprocessableEntity && refusesCEP(raw) {
		return nil, ErrCEP
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("melhor envio: HTTP %d: %s", resp.StatusCode, truncate(raw, 300))
	}
	var rows []calculateResponse
	if err := json.Unmarshal(raw, &rows); err != nil {
		return nil, fmt.Errorf("melhor envio: %w: %s", err, truncate(raw, 300))
	}
	logQuoteFailures(rows)
	if allServicesFailed(rows) {
		return nil, fmt.Errorf("melhor envio: %w", ErrServicesFailed)
	}
	return parseServices(rows), nil
}

// allServicesFailed diz se todas as linhas vieram em erro e pelo menos uma não é recusa
// fixa (G1275). Recusa do trecho ("não atende este trecho", "indisponível para o
// trecho") e do pacote ("valor segurado ultrapassa", "dimensões ultrapassam") não mudam
// tentando de novo: seguem como antes, lista vazia sem erro. Lista vazia também segue.
func allServicesFailed(rows []calculateResponse) bool {
	if len(rows) == 0 {
		return false
	}
	passing := false
	for _, r := range rows {
		if r.Error == "" {
			return false
		}
		if !fixedRefusal(r.Error) {
			passing = true
		}
	}
	return passing
}

func fixedRefusal(text string) bool {
	t := strings.ToLower(text)
	return strings.Contains(t, "trecho") || strings.Contains(t, "ultrapass")
}

// refusesCEP diz se a validação da transportadora reclamou do CEP de destino. No ar a
// chave vem "postal_code", sem dizer qual dos dois CEPs; quem diz é a mensagem, com
// "cep_destino" (G643). Sem ela continua sendo falha: CEP de origem errado é problema
// nosso, não de quem compra.
func refusesCEP(raw []byte) bool {
	var body struct {
		Errors map[string]json.RawMessage `json:"errors"`
	}
	if json.Unmarshal(raw, &body) != nil {
		return false
	}
	if _, ok := body.Errors["to.postal_code"]; ok {
		return true
	}
	return bytes.Contains(body.Errors["postal_code"], []byte("cep_destino"))
}

func parseServices(rows []calculateResponse) []Service {
	out := make([]Service, 0, len(rows))
	for _, r := range rows {
		if r.Error != "" {
			continue
		}
		price, ok := numberOf(r.CustomPrice)
		if !ok {
			if price, ok = numberOf(r.Price); !ok {
				continue
			}
		}
		if price <= 0 {
			continue
		}
		out = append(out, Service{
			ID:           r.ID,
			Name:         r.Name,
			Company:      r.Company.Name,
			PriceBRL:     price,
			DeliveryDays: r.DeliveryTime,
		})
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].PriceBRL < out[j].PriceBRL })
	return out
}

func numberOf(n json.Number) (float64, bool) {
	if n == "" {
		return 0, false
	}
	v, err := n.Float64()
	if err != nil {
		return 0, false
	}
	return v, true
}

func truncate(b []byte, n int) string {
	if len(b) <= n {
		return string(b)
	}
	return string(b[:n]) + "…"
}
