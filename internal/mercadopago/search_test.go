package mercadopago

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/mercadopago/sdk-go/pkg/config"
	"github.com/mercadopago/sdk-go/pkg/payment"
)

type stub func(*http.Request) (*http.Response, error)

func (s stub) Do(r *http.Request) (*http.Response, error) { return s(r) }

func clientWith(t *testing.T, s stub) *Client {
	t.Helper()
	cfg, err := config.New("TEST-token", config.WithHTTPClient(s))
	if err != nil {
		t.Fatal(err)
	}
	// A busca e a leitura do pagamento vão direto (direct.go); a biblioteca fica para cancelar.
	return &Client{payments: payment.NewClient(cfg), token: "TEST-token", http: &http.Client{Transport: roundTrip(s)}}
}

func reply(code int, body string) stub {
	return func(*http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: code, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(body))}, nil
	}
}

const searchBody = `{"paging":{"total":2,"limit":50,"offset":0},"results":[
 {"id":7,"status":"rejected","status_detail":"cc_rejected_high_risk","external_reference":"abc","date_created":"2026-11-29T18:25:00.000-04:00",
  "payer":{"email":"fulano@exemplo.com","identification":{"type":"CPF","number":"00000000000"}},"card":{"last_four_digits":"4242","cardholder":{"name":"FULANO"}}},
 {"id":8,"status":"approved","external_reference":"de-outro","payer":{"email":"beltrano@exemplo.com"}}]}`

func TestPaymentsByReference(t *testing.T) {
	var got *http.Request
	c := clientWith(t, func(r *http.Request) (*http.Response, error) {
		got = r
		return reply(200, searchBody)(r)
	})
	list, err := c.PaymentsByReference(context.Background(), "abc")
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 1 || list[0].ID != 7 || list[0].Status != "rejected" || list[0].StatusDetail != "cc_rejected_high_risk" || list[0].CreatedAt.IsZero() {
		t.Fatalf("%+v (o pagamento de outra referência não entra)", list)
	}
	if s := fmt.Sprintf("%+v", list); strings.Contains(s, "exemplo.com") || strings.Contains(s, "4242") || strings.Contains(s, "FULANO") {
		t.Fatalf("dado do comprador: %s", s)
	}
	if n := reflect.TypeFor[PaymentResult]().NumField(); n != 4 {
		t.Errorf("PaymentResult tem %d campos: só número, situação, motivo e hora", n)
	}
	q := got.URL.Query()
	if got.Method != http.MethodGet || got.URL.Path != "/v1/payments/search" || q.Get("external_reference") != "abc" || q.Get("limit") != "50" {
		t.Fatalf("%s %s", got.Method, got.URL)
	}
}

func TestPaymentsByReferenceRefusesEmpty(t *testing.T) {
	c := clientWith(t, func(*http.Request) (*http.Response, error) {
		t.Fatal("perguntou sem referência: viria pagamento de qualquer um")
		return nil, nil
	})
	if _, err := c.PaymentsByReference(context.Background(), ""); err == nil {
		t.Fatal("sem erro")
	}
}

// O erro vai para o log: nada do corpo da resposta nem do endereço entra nele.
func TestPaymentsByReferenceErrorsCarryNoBody(t *testing.T) {
	cases := map[string]stub{
		"HTTP 400": reply(400, `{"message":"fulano@exemplo.com"}`),
		"HTTP 500": reply(500, `fulano@exemplo.com`),
		"ilegível": reply(200, `{"results": fulano@exemplo.com`),
		"rede":     func(*http.Request) (*http.Response, error) { return nil, errors.New("dial fulano@exemplo.com") },
	}
	for want, s := range cases {
		_, err := clientWith(t, s).PaymentsByReference(context.Background(), "abc")
		if err == nil || !strings.Contains(err.Error(), want) || strings.Contains(err.Error(), "exemplo.com") {
			t.Errorf("%s: %v", want, err)
		}
	}
}

func TestPaymentsByReferenceTimeout(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	c := clientWith(t, func(r *http.Request) (*http.Response, error) {
		<-r.Context().Done()
		return nil, r.Context().Err()
	})
	if _, err := c.PaymentsByReference(ctx, "abc"); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("%v", err)
	}
}

func TestGetPaymentReadsSiteKey(t *testing.T) {
	c := clientWith(t, func(r *http.Request) (*http.Response, error) {
		return reply(200, `{"id":7,"status":"rejected","external_reference":"abc","metadata":{"site_key":"abc-cartao-1"}}`)(r)
	})
	if pay, err := c.GetPayment(context.Background(), 7); err != nil || pay.SiteKey != "abc-cartao-1" {
		t.Fatalf("%+v %v", pay, err)
	}
}
