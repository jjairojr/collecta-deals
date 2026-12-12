package mercadopago

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestCancelPaymentSendsCancelledOnce(t *testing.T) {
	var calls int
	var method, path, body string
	c := clientWith(t, func(r *http.Request) (*http.Response, error) {
		calls++
		method, path = r.Method, r.URL.Path
		b, _ := io.ReadAll(r.Body)
		body = string(b)
		return reply(200, `{"id":5001,"status":"cancelled","status_detail":"by_collector"}`)(r)
	})
	if err := c.CancelPayment(context.Background(), 5001); err != nil {
		t.Fatal(err)
	}
	if calls != 1 || method != http.MethodPut || path != "/v1/payments/5001" || !strings.Contains(body, `"status":"cancelled"`) {
		t.Fatalf("%d %s %s %s", calls, method, path, body)
	}
}

func TestCancelPaymentErrors(t *testing.T) {
	for _, tc := range []struct {
		name, body, want string
		code             int
	}{
		{"aprovado não cancela", `{"message":"Invalid status","cause":[{"description":"fulano@exemplo.com"}]}`, "HTTP 400", 400},
		{"Mercado Pago fora", `<html>`, "HTTP 502", 502},
		{"não ficou cancelado", `{"id":5001,"status":"approved"}`, "ficou approved", 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			c := clientWith(t, func(r *http.Request) (*http.Response, error) {
				calls++
				return reply(tc.code, tc.body)(r)
			})
			err := c.CancelPayment(context.Background(), 5001)
			if err == nil || !strings.Contains(err.Error(), tc.want) || strings.Contains(err.Error(), "exemplo.com") {
				t.Fatalf("err = %v", err)
			}
			if calls != 1 {
				t.Fatalf("%d envios", calls)
			}
		})
	}
}
