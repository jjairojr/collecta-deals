package checkoutfake

import (
	"bytes"
	"context"
	"encoding/base64"
	"image/png"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
)

func TestFakePix(t *testing.T) {
	g := NewGateway()
	ctx := context.Background()
	in := mercadopago.PixPaymentInput{OrderID: "a", Number: 1, AmountBRL: 10, IdempotencyKey: "a-pix", ExpiresAt: time.Now().Add(time.Hour)}
	first, err := g.CreatePixPayment(ctx, in)
	if err != nil || first.Status != "pending" || first.Code == "" {
		t.Fatalf("pix = %+v, %v", first, err)
	}
	raw, err := base64.StdEncoding.DecodeString(first.QRBase64)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := png.Decode(bytes.NewReader(raw)); err != nil {
		t.Fatal(err)
	}
	if again, _ := g.CreatePixPayment(ctx, in); again.ID != first.ID || again.Code != first.Code {
		t.Fatalf("a mesma chave criou outro Pix: %+v", again)
	}
	if pay, _ := g.GetPayment(ctx, first.ID); pay.Status != "approved" || pay.AmountBRL != 10 {
		t.Fatalf("consulta = %+v", pay)
	}
	in.OrderID, in.IdempotencyKey, in.ExpiresAt = "b", "b-pix", time.Now().Add(-time.Minute)
	late, _ := g.CreatePixPayment(ctx, in)
	if pay, _ := g.GetPayment(ctx, late.ID); pay.Status != "cancelled" || pay.StatusDetail != "expired" {
		t.Fatalf("vencido = %+v", pay)
	}
}
