package mercadopago

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func cardInput() CardPaymentInput {
	return CardPaymentInput{
		OrderID: "abc123", Number: 91, AmountBRL: 96.37, Token: "tok", PaymentMethodID: "master", IssuerID: "24", Installments: 6,
		DocType: "CPF", DocNumber: "12345678909",
		Items: []Item{
			{ID: "sku-1", Title: "Booster", Description: "sealed · pokemon", Category: CategoryCollectibles, Qty: 1, UnitBRL: 64.29},
			{ID: "frete", Title: "Frete — Correios PAC", Qty: 1, UnitBRL: 32.08},
		},
		Payer:           Payer{Name: "Ana Souza Lima", Email: "ana@example.com", Phone: "11999998888", CPF: "52998224725", FirstPurchase: true},
		Address:         Address{ZipCode: "01310100", Street: "Avenida Paulista", Number: "1000", City: "São Paulo", State: "SP"},
		DeviceID:        "armor.x",
		IPAddress:       "200.1.2.3",
		NotificationURL: "https://api.test/api/orders/mp-webhook",
		IdempotencyKey:  "abc123-cartao-1",
	}
}

func TestCreateCardPaymentRequest(t *testing.T) {
	var got map[string]any
	var hdr http.Header
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hdr = r.Header.Clone()
		if r.URL.Path != "/v1/payments" || r.Method != http.MethodPost {
			t.Errorf("rota %s %s", r.Method, r.URL.Path)
		}
		raw, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(raw, &got)
		_, _ = io.WriteString(w, `{"id":123,"status":"pending","status_detail":"pending_challenge","external_reference":"abc123","transaction_amount":96.37,"payment_method_id":"master","payment_type_id":"credit_card","installments":6,"date_created":"2026-12-04T10:00:00.000-03:00","metadata":{"site_key":"abc123-cartao-1"},"three_ds_info":{"external_resource_url":"https://acs.test/c","creq":"CREQ"}}`)
	}))
	defer srv.Close()
	c := &Client{token: "TEST-token", apiBase: srv.URL, http: srv.Client()}
	pay, err := c.CreateCardPayment(context.Background(), cardInput())
	if err != nil {
		t.Fatal(err)
	}
	if hdr.Get("Authorization") != "Bearer TEST-token" || hdr.Get("X-meli-session-id") != "armor.x" || hdr.Get("X-Idempotency-Key") != "abc123-cartao-1" {
		t.Fatalf("headers = %v", hdr)
	}
	if got["transaction_amount"] != 96.37 || got["token"] != "tok" || got["installments"] != float64(6) || got["three_d_secure_mode"] != "optional" || got["external_reference"] != "abc123" || got["statement_descriptor"] != "COLLECTA" {
		t.Fatalf("body = %v", got)
	}
	if got["metadata"].(map[string]any)["site_key"] != "abc123-cartao-1" || pay.SiteKey != "abc123-cartao-1" {
		t.Fatalf("chave do envio: %v, %q", got["metadata"], pay.SiteKey)
	}
	payer := got["payer"].(map[string]any)
	if payer["email"] != "ana@example.com" || payer["first_name"] != "Ana" || payer["identification"].(map[string]any)["number"] != "12345678909" {
		t.Fatalf("payer = %v", payer)
	}
	info := got["additional_info"].(map[string]any)
	items := info["items"].([]any)
	if len(items) != 2 || items[0].(map[string]any)["category_id"] != "art" || items[1].(map[string]any)["category_id"] != "others" || info["ip_address"] != "200.1.2.3" {
		t.Fatalf("additional_info = %v", info)
	}
	extra := info["payer"].(map[string]any)
	if extra["last_name"] != "Souza Lima" || extra["is_first_purchase_online"] != true || extra["phone"].(map[string]any)["area_code"] != "11" || extra["address"].(map[string]any)["zip_code"] != "01310100" {
		t.Fatalf("additional_info.payer = %v", extra)
	}
	if info["shipments"].(map[string]any)["receiver_address"].(map[string]any)["city_name"] != "São Paulo" {
		t.Fatalf("shipments = %v", info["shipments"])
	}
	if pay.ID != 123 || pay.Status != "pending" || pay.ChallengeURL != "https://acs.test/c" || pay.ChallengeCreq != "CREQ" || pay.Installments != 6 || pay.CreatedAt.IsZero() {
		t.Fatalf("pay = %+v", pay)
	}
}

func TestCreateCardPaymentDocFallbackAndErrors(t *testing.T) {
	in := cardInput()
	in.DocType, in.DocNumber = "", ""
	req := cardRequest(in)
	if req.Payer.Identification.Type != "CPF" || req.Payer.Identification.Number != "52998224725" {
		t.Fatalf("doc = %+v", req.Payer.Identification)
	}
	in.Address = Address{}
	if req := cardRequest(in); req.AdditionalInfo.Shipments != nil || req.AdditionalInfo.Payer.Address != nil {
		t.Fatal("retirada não manda endereço")
	}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = io.WriteString(w, `{"message":"invalid card token","cause":[{"code":2006,"description":"ana@example.com"}]}`)
	}))
	defer srv.Close()
	c := &Client{token: "t", apiBase: srv.URL, http: &http.Client{Timeout: 5 * time.Second}}
	_, err := c.CreateCardPayment(context.Background(), cardInput())
	if !errors.Is(err, ErrCardRequest) || !strings.Contains(err.Error(), "2006") || strings.Contains(err.Error(), "ana@") {
		t.Fatalf("err = %v", err)
	}
}

// Só vale "nada foi cobrado" quando dá para ter certeza; na dúvida, pode ter cobrado.
func TestCreateCardPaymentSaysWhenNothingWasCharged(t *testing.T) {
	for _, tc := range []struct {
		name               string
		status             int
		body               string
		notCharged, reject bool
	}{
		{"dado inválido", 400, `{"message":"invalid card token"}`, true, true},
		{"validação", 422, `{}`, true, true},
		{"chave da loja recusada", 401, `{}`, true, false},
		{"bloqueado", 403, `{}`, true, false},
		{"pedidos demais", 429, `{}`, true, false},
		{"demora", 408, `{}`, false, false},
		{"mesmo envio em andamento", 409, `{}`, false, false},
		{"erro do Mercado Pago", 500, `{"message":"internal_error"}`, false, false},
		{"fora do ar", 502, `<html>`, false, false},
		{"sem resposta a tempo", 504, ``, false, false},
		{"resposta cortada", 201, `{"id":12`, false, false},
		{"resposta sem pagamento", 201, `{}`, false, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tc.status)
				_, _ = io.WriteString(w, tc.body)
			}))
			defer srv.Close()
			c := &Client{token: "t", apiBase: srv.URL, http: &http.Client{Timeout: 5 * time.Second}}
			_, err := c.CreateCardPayment(context.Background(), cardInput())
			if err == nil || errors.Is(err, ErrNotCharged) != tc.notCharged || errors.Is(err, ErrCardRequest) != tc.reject {
				t.Fatalf("err = %v", err)
			}
		})
	}
}

func TestCreateCardPaymentNetworkFailure(t *testing.T) {
	// O Mercado Pago recebeu o envio e a conexão caiu antes da resposta.
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		conn, _, err := w.(http.Hijacker).Hijack()
		if err != nil {
			t.Error(err)
			return
		}
		_ = conn.Close()
	}))
	c := &Client{token: "t", apiBase: srv.URL, http: &http.Client{Timeout: 5 * time.Second}}
	if _, err := c.CreateCardPayment(context.Background(), cardInput()); err == nil || errors.Is(err, ErrNotCharged) {
		t.Fatalf("queda depois do envio: %v", err)
	}
	srv.Close()
	// Agora ninguém atende: o envio nem saiu.
	if _, err := c.CreateCardPayment(context.Background(), cardInput()); !errors.Is(err, ErrNotCharged) || errors.Is(err, ErrCardRequest) {
		t.Fatalf("sem conexão: %v", err)
	}
}
