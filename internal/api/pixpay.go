package api

import (
	"context"
	"slices"
	"strings"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

const (
	sitePixTimeout    = 15 * time.Second
	sitePixReuseFloor = 10 * time.Minute
)

type publicPix struct {
	PaymentID   int64  `json:"paymentId"`
	Code        string `json:"code,omitempty"`
	QRBase64    string `json:"qrBase64,omitempty"`
	SecondsLeft int    `json:"secondsLeft,omitempty"`
}

func (s *Server) pixGateway() (mercadopago.PixGateway, bool) {
	if !s.Checkout.PixInSite || s.Checkout.Gateway == nil {
		return nil, false
	}
	gw, ok := s.Checkout.Gateway.(mercadopago.PixGateway)
	return gw, ok
}

func (s *Server) createSitePix(ctx context.Context, o orders.Order, items []mercadopago.Item, payer mercadopago.Payer, deviceID, notificationURL string) orders.Order {
	gw, ok := s.pixGateway()
	if !ok || o.PaymentMethod != orders.PaymentPix {
		return o
	}
	ctx, cancel := context.WithTimeout(ctx, sitePixTimeout)
	defer cancel()
	pay, err := gw.CreatePixPayment(ctx, mercadopago.PixPaymentInput{
		OrderID:         o.ID,
		Number:          o.Number,
		AmountBRL:       o.Totals.TotalBRL,
		Items:           items,
		Payer:           payer,
		Address:         preferenceAddress(o.Address),
		DeviceID:        deviceID,
		NotificationURL: notificationURL,
		ExpiresAt:       o.ExpiresAt.In(saoPaulo),
		IdempotencyKey:  o.ID + "-pix",
	})
	if err != nil {
		s.logCheckout("pix no site pedido #%d, segue pela página do Mercado Pago: %v", o.Number, err)
		return o
	}
	saved, err := s.Checkout.Orders.Update(o.ID, func(cur *orders.Order) {
		cur.MP.Pix = &orders.PixCharge{PaymentID: pay.ID, Code: pay.Code, QRBase64: pay.QRBase64, ExpiresAt: o.ExpiresAt}
	})
	if err != nil {
		s.logCheckout("pix no site pedido #%d não foi salvo, segue pela página do Mercado Pago: %v", o.Number, err)
		return o
	}
	if err := s.applyPayment(ctx, pay.Payment); err != nil {
		s.logCheckout("pix no site pagamento %d: %v", pay.ID, err)
	}
	s.logCheckout("pix no site pagamento %d %s → pedido #%d", pay.ID, pay.Status, o.Number)
	return saved
}

func pixView(o orders.Order, now time.Time) *publicPix {
	if o.MP.Pix == nil {
		return nil
	}
	out := &publicPix{PaymentID: o.MP.Pix.PaymentID}
	if o.PixPayable(now) {
		out.Code = o.MP.Pix.Code
		out.QRBase64 = o.MP.Pix.QRBase64
		out.SecondsLeft = int(o.MP.Pix.ExpiresAt.Sub(now) / time.Second)
	}
	return out
}

// isSitePix diz se o pagamento é o Pix criado no site para o pedido.
func isSitePix(o *orders.Order, pay mercadopago.Payment) bool {
	return o.MP.Pix != nil && o.MP.Pix.PaymentID == pay.ID
}

func pixRanOut(o *orders.Order, pay mercadopago.Payment, now time.Time) bool {
	return o.MP.Pix != nil && o.MP.Pix.PaymentID == pay.ID && pay.Status == "cancelled" &&
		(pay.StatusDetail == "expired" || !now.Before(o.ExpiresAt))
}

func (s *Server) samePixOrder(want orders.Order, promoCode string, couponIDs []string) (orders.Order, bool) {
	if _, ok := s.pixGateway(); !ok || want.PaymentMethod != orders.PaymentPix {
		return orders.Order{}, false
	}
	all, err := s.Checkout.Orders.List()
	if err != nil {
		return orders.Order{}, false
	}
	now := time.Now()
	for _, o := range all {
		if !o.PixPayable(now) || o.MP.Pix.ExpiresAt.Sub(now) < sitePixReuseFloor {
			continue
		}
		if o.Buyer != want.Buyer || o.Address != want.Address || o.Shipping != want.Shipping || o.PaymentMethod != want.PaymentMethod ||
			o.CollectaUserID != want.CollectaUserID || o.MarketingOptIn != want.MarketingOptIn {
			continue
		}
		if slices.EqualFunc(o.Lines, want.Lines, sameLine) && samePromo(o.Promo, promoCode) && sameCoupons(o.Coupons, couponIDs) {
			return o, true
		}
	}
	return orders.Order{}, false
}

func sameLine(a, b orders.Line) bool {
	return a.SKU == b.SKU && a.Qty == b.Qty && cents(a.UnitBRL) == cents(b.UnitBRL)
}

func samePromo(p *orders.Promo, code string) bool {
	if p == nil {
		return code == ""
	}
	return p.Code == code
}

// samePromoSKUs diz se o Pix aberto deu o desconto nas mesmas linhas de agora.
// Uma novidade que venceu muda o total, e o Pix velho não serve mais.
func samePromoSKUs(p *orders.Promo, skus []string) bool {
	if p == nil {
		return len(skus) == 0
	}
	return sameSKUSet(p.SKUs, skus)
}

func sameCoupons(have []orders.Coupon, want []string) bool {
	ids := make([]string, 0, len(have))
	for _, c := range have {
		ids = append(ids, c.ID)
	}
	want = slices.Clone(want)
	slices.Sort(ids)
	slices.Sort(want)
	return slices.Equal(ids, want)
}

func orderPage(site string, o orders.Order) string {
	return strings.TrimRight(site, "/") + "/pedido/" + o.ID
}

func (s *Server) orderCreated(o orders.Order, site string) map[string]any {
	link := o.MP.InitPoint
	if o.MP.Pix != nil {
		link = orderPage(site, o)
	}
	return map[string]any{
		"id":        o.ID,
		"number":    o.Number,
		"initPoint": link,
		"expiresAt": o.ExpiresAt,
		"cardForm":  s.cardFormFor(o),
	}
}
