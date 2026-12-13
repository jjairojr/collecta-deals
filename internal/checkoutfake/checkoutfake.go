package checkoutfake

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"opdeals/internal/collecta"
	"opdeals/internal/mercadopago"
	"opdeals/internal/shipping"
)

type Gateway struct {
	mu       sync.Mutex
	next     int64
	payments map[int64]mercadopago.Payment
	pix      map[int64]fakePix
}

type fakePix struct {
	key       string
	code      string
	expiresAt time.Time
}

func NewGateway() *Gateway {
	return &Gateway{next: 1000, payments: map[int64]mercadopago.Payment{}, pix: map[int64]fakePix{}}
}

func (g *Gateway) CreatePreference(_ context.Context, in mercadopago.PreferenceInput) (mercadopago.Preference, error) {
	total := 0.0
	for _, it := range in.Items {
		total += float64(it.Qty) * it.UnitBRL
	}
	method := "pix"
	if in.Method == mercadopago.MethodCard {
		method = "master"
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	g.next++
	id := g.next
	g.payments[id] = mercadopago.Payment{
		ID:                id,
		Status:            "approved",
		StatusDetail:      "accredited",
		ExternalReference: in.OrderID,
		AmountBRL:         total,
		Method:            method,
	}
	sep := "?"
	if strings.Contains(in.ReturnURL, "?") {
		sep = "&"
	}
	return mercadopago.Preference{
		ID:        fmt.Sprintf("fake-%d", id),
		InitPoint: fmt.Sprintf("%s%sr=success&payment_id=%d&status=approved", in.ReturnURL, sep, id),
	}, nil
}

func (g *Gateway) GetPayment(_ context.Context, id int64) (mercadopago.Payment, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.settlePix(id)
	p, ok := g.payments[id]
	if !ok {
		return mercadopago.Payment{}, fmt.Errorf("fake payment %d not found", id)
	}
	return p, nil
}

// PaymentsByReference não acha nada: no checkout falso o pagamento existe desde a
// criação do pedido, então não diz se a pessoa tentou pagar.
func (g *Gateway) PaymentsByReference(context.Context, string) ([]mercadopago.PaymentResult, error) {
	return nil, nil
}

type Quoter struct{}

func (Quoter) Quote(_ context.Context, _, toCEP string, products []shipping.Product) ([]shipping.Service, error) {
	if strings.HasPrefix(toCEP, "98") {
		return nil, errors.New("transportadora de teste fora do ar")
	}
	if strings.HasPrefix(toCEP, "99") {
		return nil, nil
	}
	weight := 0.0
	for _, p := range products {
		weight += p.Weight * float64(p.Quantity)
	}
	extra := weight * 10
	if strings.HasPrefix(toCEP, "74") { // Goiânia, sem PAC, como no Melhor Envio
		return []shipping.Service{
			{ID: 3, Name: ".Package", Company: "Jadlog", PriceBRL: 22.4 + extra, DeliveryDays: 4},
			{ID: 2, Name: "SEDEX", Company: "Correios", PriceBRL: 27.9 + extra, DeliveryDays: 1},
		}, nil
	}
	out := make([]shipping.Service, 0, 3)
	if miniEnviosFits(products) {
		out = append(out, shipping.Service{ID: 17, Name: "Mini Envios", Company: "Correios", PriceBRL: 12.5 + extra, DeliveryDays: 9})
	}
	return append(out,
		shipping.Service{ID: 1, Name: "PAC", Company: "Correios", PriceBRL: 21.9 + extra, DeliveryDays: 7},
		shipping.Service{ID: 2, Name: "SEDEX", Company: "Correios", PriceBRL: 38.4 + extra, DeliveryDays: 3},
	), nil
}

// MiniEnviosMaxInsuranceBRL é o maior valor declarado com que o Melhor Envio
// ainda cota o Mini Envios (guia do Melhor Envio; no ar, em 13/12, R$ 111,80
// passou e R$ 115,50 não).
const MiniEnviosMaxInsuranceBRL = 111.93

// miniEnviosFits imita o Melhor Envio: ele tira o Mini Envios da cotação quando
// algum pacote passa de 300 g, de 24×16×4 cm ou do valor declarado máximo.
func miniEnviosFits(products []shipping.Product) bool {
	for _, p := range products {
		if p.Weight > 0.3 || p.InsuranceValue > MiniEnviosMaxInsuranceBRL || p.Length > 24 || p.Width > 16 || p.Height > 4 {
			return false
		}
	}
	return true
}

type Coupons struct{}

func (Coupons) Reserve(_ context.Context, _ string, couponIDs []string, _ int64) ([]collecta.Coupon, error) {
	out := make([]collecta.Coupon, 0, len(couponIDs))
	for _, id := range couponIDs {
		out = append(out, collecta.Coupon{ID: id, Code: "IND-" + strings.ToUpper(id), ValueCents: 1000})
	}
	return out, nil
}

func (Coupons) Release(_ context.Context, _ []string) error {
	return nil
}
