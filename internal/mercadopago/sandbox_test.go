//go:build sandbox

package mercadopago

// Teste no sandbox do Mercado Pago, fora do go test normal:
//   MP_TEST_ACCESS_TOKEN=... MP_TEST_PUBLIC_KEY=... go test -tags sandbox -run Sandbox ./internal/mercadopago/
// Usa só credenciais de teste e cartões de teste do MP; nada é cobrado.

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"testing"
	"time"
)

func sandboxToken(t *testing.T, publicKey, holder string) string {
	t.Helper()
	body, _ := json.Marshal(map[string]any{
		"card_number": "4235647728025682", "expiration_month": 11, "expiration_year": 2030, "security_code": "123",
		"cardholder": map[string]any{"name": holder, "identification": map[string]string{"type": "CPF", "number": "12345678909"}},
	})
	url := "https://api.mercadopago.com/v1/card_tokens?public_key=" + publicKey
	req, _ := http.NewRequest(http.MethodPost, url, bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if os.Getenv("MP_TOKEN_BY_ACCESS") == "1" {
		req, _ = http.NewRequest(http.MethodPost, "https://api.mercadopago.com/v1/card_tokens", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+os.Getenv("MP_TEST_ACCESS_TOKEN"))
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var out struct {
		ID string `json:"id"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&out)
	if resp.StatusCode >= 300 || out.ID == "" {
		t.Fatalf("card token: HTTP %d", resp.StatusCode)
	}
	return out.ID
}

func TestSandboxCardPayment(t *testing.T) {
	token, public := os.Getenv("MP_TEST_ACCESS_TOKEN"), os.Getenv("MP_TEST_PUBLIC_KEY")
	if token == "" || public == "" {
		t.Skip("sem credenciais de teste")
	}
	c, err := New(token)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ holder, want string }{{"APRO", "approved"}, {"OTHE", "rejected"}} {
		in := cardInput()
		in.OrderID = fmt.Sprintf("sandbox-%d", time.Now().UnixNano())
		in.Payer.Email = os.Getenv("MP_TEST_PAYER_EMAIL")
		in.Token = sandboxToken(t, public, tc.holder)
		in.PaymentMethodID = "visa"
		in.IssuerID = ""
		in.IdempotencyKey = in.OrderID
		in.NotificationURL = ""
		pay, err := c.CreateCardPayment(context.Background(), in)
		if err != nil {
			t.Fatalf("%s: %v", tc.holder, err)
		}
		t.Logf("%s → pagamento %d %s (%s) %.2f em %dx", tc.holder, pay.ID, pay.Status, pay.StatusDetail, pay.AmountBRL, pay.Installments)
		if pay.Status != tc.want || pay.ExternalReference != in.OrderID || pay.AmountBRL != in.AmountBRL {
			t.Fatalf("%s: %+v", tc.holder, pay.Payment)
		}
	}
}
