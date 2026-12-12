package mercadopago

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func pixInput() PixPaymentInput {
	card := cardInput()
	return PixPaymentInput{
		OrderID: card.OrderID, Number: card.Number, AmountBRL: card.AmountBRL, Items: card.Items, Payer: card.Payer, Address: card.Address,
		DeviceID: card.DeviceID, NotificationURL: card.NotificationURL, IdempotencyKey: "abc123-pix",
		ExpiresAt: time.Date(2026, 12, 11, 16, 30, 5, 123456789, time.FixedZone("-03", -3*3600)),
	}
}

const pixReply = `{"id":777,"status":"pending","status_detail":"pending_waiting_transfer","external_reference":"abc123","transaction_amount":96.37,"payment_method_id":"pix","payment_type_id":"bank_transfer","date_created":"2026-12-11T14:30:05.000-03:00","point_of_interaction":{"type":"OPENPLATFORM","transaction_data":{"qr_code":"000201PIX","qr_code_base64":"aW1hZ2Vt"}}}`

func pixClient(t *testing.T, status int, reply string, check func(http.Header, []byte)) *Client {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		if r.URL.Path != "/v1/payments" || r.Method != http.MethodPost {
			t.Errorf("rota %s %s", r.Method, r.URL.Path)
		}
		if check != nil {
			check(r.Header, raw)
		}
		w.WriteHeader(status)
		_, _ = io.WriteString(w, reply)
	}))
	t.Cleanup(srv.Close)
	return &Client{token: "TEST-token", apiBase: srv.URL, http: srv.Client()}
}

func TestCreatePixPaymentRequest(t *testing.T) {
	var got, card map[string]any
	var hdr http.Header
	c := pixClient(t, http.StatusCreated, pixReply, func(h http.Header, raw []byte) {
		hdr = h.Clone()
		_ = json.Unmarshal(raw, &got)
	})
	pay, err := c.CreatePixPayment(context.Background(), pixInput())
	if err != nil {
		t.Fatal(err)
	}
	if pay.ID != 777 || pay.Status != "pending" || pay.Code != "000201PIX" || pay.QRBase64 != "aW1hZ2Vt" || pay.AmountBRL != 96.37 || pay.ExternalReference != "abc123" {
		t.Fatalf("pagamento = %+v", pay)
	}
	if hdr.Get("Authorization") != "Bearer TEST-token" || hdr.Get("X-Idempotency-Key") != "abc123-pix" || hdr.Get("X-meli-session-id") != "armor.x" {
		t.Fatalf("headers = %v", hdr)
	}
	want := map[string]any{
		"payment_method_id": "pix", "transaction_amount": 96.37, "external_reference": "abc123",
		"notification_url": "https://api.test/api/orders/mp-webhook", "date_of_expiration": "2026-12-11T16:30:05.123-03:00",
	}
	for k, v := range want {
		if got[k] != v {
			t.Errorf("%s = %v, quero %v", k, got[k], v)
		}
	}
	for _, k := range []string{"token", "installments", "issuer_id", "three_d_secure_mode", "statement_descriptor"} {
		if v, ok := got[k]; ok {
			t.Errorf("campo do cartão no Pix: %s = %v", k, v)
		}
	}
	meta := got["metadata"].(map[string]any)
	if meta["order_number"] != float64(91) || meta["checkout"] != "site" {
		t.Fatalf("metadata = %v", meta)
	}
	in := cardInput()
	in.DocType, in.DocNumber, in.IPAddress = "", "", ""
	raw, _ := json.Marshal(cardRequest(in))
	_ = json.Unmarshal(raw, &card)
	for _, k := range []string{"payer", "additional_info"} {
		a, _ := json.Marshal(got[k])
		b, _ := json.Marshal(card[k])
		if string(a) != string(b) {
			t.Errorf("%s diferente do cartão:\n%s\n%s", k, a, b)
		}
	}
}

func TestCreatePixPaymentErrors(t *testing.T) {
	cases := map[string]struct {
		status int
		reply  string
	}{
		"recusado":       {400, `{"message":"Invalid payer ana@example.com 52998224725","cause":[{"code":2067,"description":"ana@example.com"},{"code":"ana@example.com"}]}`},
		"sem QR":         {201, `{"id":777,"status":"pending","external_reference":"abc123","transaction_amount":96.37}`},
		"não pendente":   {201, strings.Replace(pixReply, `"pending"`, `"rejected"`, 1)},
		"outro valor":    {201, strings.Replace(pixReply, "96.37", "1.00", 1)},
		"outro pedido":   {201, strings.Replace(pixReply, "abc123", "zzz", 1)},
		"ilegível":       {201, `<html>ana@example.com`},
		"fora do ar":     {503, `ana@example.com`},
		"sem pagamento":  {201, `{}`},
		"resposta vazia": {201, ``},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			_, err := pixClient(t, c.status, c.reply, nil).CreatePixPayment(context.Background(), pixInput())
			if err == nil {
				t.Fatal("quero erro")
			}
			for _, secret := range []string{"ana@", "52998224725", "Invalid payer", "000201PIX", "aW1hZ2Vt"} {
				if strings.Contains(err.Error(), secret) {
					t.Fatalf("erro vaza %q: %v", secret, err)
				}
			}
			if name == "recusado" && !strings.Contains(err.Error(), "2067") {
				t.Fatalf("falta o código da causa: %v", err)
			}
		})
	}
}
