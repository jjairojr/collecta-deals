package checkoutfake

import (
	"bytes"
	"context"
	"encoding/base64"
	"fmt"
	"hash/fnv"
	"image"
	"image/color"
	"image/png"
	"math/rand/v2"
	"time"

	"opdeals/internal/mercadopago"
)

const (
	qrModules = 33
	qrMargin  = 4
	qrScale   = 6
)

func (g *Gateway) CreatePixPayment(_ context.Context, in mercadopago.PixPaymentInput) (mercadopago.PixPayment, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	for id, p := range g.pix {
		if p.key == in.IdempotencyKey {
			return g.pixReply(id)
		}
	}
	g.next++
	id := g.next
	g.payments[id] = mercadopago.Payment{
		ID:                id,
		Status:            "pending",
		StatusDetail:      "pending_waiting_transfer",
		ExternalReference: in.OrderID,
		AmountBRL:         in.AmountBRL,
		Method:            "pix",
		Type:              "bank_transfer",
		CreatedAt:         time.Now(),
	}
	g.pix[id] = fakePix{key: in.IdempotencyKey, code: fmt.Sprintf("PIX-DE-MENTIRA-NAO-PAGUE-%d-%s-%.2f", in.Number, in.OrderID, in.AmountBRL), expiresAt: in.ExpiresAt}
	return g.pixReply(id)
}

func (g *Gateway) pixReply(id int64) (mercadopago.PixPayment, error) {
	p := g.pix[id]
	qr, err := fakeQR(p.code)
	if err != nil {
		return mercadopago.PixPayment{}, err
	}
	return mercadopago.PixPayment{Payment: g.payments[id], Code: p.code, QRBase64: qr}, nil
}

func (g *Gateway) settlePix(id int64) {
	p, ok := g.pix[id]
	pay := g.payments[id]
	if !ok || pay.Status != "pending" {
		return
	}
	pay.Status, pay.StatusDetail = "approved", "accredited"
	if !time.Now().Before(p.expiresAt) {
		pay.Status, pay.StatusDetail = "cancelled", "expired"
	}
	g.payments[id] = pay
}

func fakeQR(text string) (string, error) {
	h := fnv.New64a()
	_, _ = h.Write([]byte(text))
	r := rand.New(rand.NewPCG(h.Sum64(), 1))
	side := (qrModules + 2*qrMargin) * qrScale
	img := image.NewGray(image.Rect(0, 0, side, side))
	for i := range img.Pix {
		img.Pix[i] = 255
	}
	for y := range qrModules {
		for x := range qrModules {
			if dark, corner := finder(x, y); (corner && dark) || (!corner && r.IntN(2) == 0) {
				for i := range qrScale * qrScale {
					img.SetGray((x+qrMargin)*qrScale+i%qrScale, (y+qrMargin)*qrScale+i/qrScale, color.Gray{})
				}
			}
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		return "", err
	}
	return base64.StdEncoding.EncodeToString(buf.Bytes()), nil
}

func finder(x, y int) (dark, corner bool) {
	if x > qrModules/2 {
		x = qrModules - 1 - x
		if y > qrModules/2 {
			return false, false
		}
	}
	if y > qrModules/2 {
		y = qrModules - 1 - y
	}
	if x > 7 || y > 7 {
		return false, false
	}
	ring := max(abs(x-3), abs(y-3))
	return ring == 3 || ring <= 1, true
}

func abs(n int) int {
	if n < 0 {
		return -n
	}
	return n
}
