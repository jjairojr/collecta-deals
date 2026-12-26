package mercadopago

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/mercadopago/sdk-go/pkg/payment"

	"opdeals/internal/netfail"
)

// approvedPixBody é a forma da resposta de GET /v1/payments/{id} de um Pix aprovado: os
// blocos que só aparecem depois do pagamento (date_approved, transaction_details,
// fee_details e o banco de quem pagou em point_of_interaction.transaction_data.bank_info).
// Os valores são inventados: nenhum dado de comprador de verdade.
const approvedPixBody = `{
 "id": 140000000001,
 "date_created": "2026-12-26T13:03:27.000-04:00",
 "date_approved": "2026-12-26T13:03:55.000-04:00",
 "date_last_updated": "2026-12-26T13:03:56.000-04:00",
 "date_of_expiration": "2026-12-26T15:03:27.000-04:00",
 "money_release_date": "2026-12-26T13:03:55.000-04:00",
 "money_release_status": "released",
 "operation_type": "regular_payment",
 "issuer_id": "12501",
 "payment_method_id": "pix",
 "payment_type_id": "bank_transfer",
 "payment_method": {"id": "pix", "type": "bank_transfer", "issuer_id": "12501"},
 "status": "approved",
 "status_detail": "accredited",
 "currency_id": "BRL",
 "description": "Pedido #9",
 "live_mode": true,
 "sponsor_id": null,
 "authorization_code": null,
 "collector_id": 100000001,
 "payer": {"id": "200000001", "email": "comprador@example.com", "identification": {"type": "CPF", "number": "00000000000"}, "type": null, "first_name": null, "last_name": null, "phone": {"area_code": null, "number": null, "extension": null}},
 "metadata": {"order_number": 9, "checkout": "site", "site_key": "ord-abc-pix-1"},
 "additional_info": {"items": [{"id": "sku-1", "title": "Carta", "quantity": "1", "unit_price": "125.5", "category_id": "art"}], "tracking_id": "platform:v1-blacklabel,so:ALL,type:N/A,security:none"},
 "order": {},
 "external_reference": "ord-abc",
 "transaction_amount": 125.5,
 "transaction_amount_refunded": 0,
 "coupon_amount": 0,
 "differential_pricing_id": null,
 "installments": 1,
 "transaction_details": {"payment_method_reference_id": null, "acquirer_reference": null, "net_received_amount": 124.62, "total_paid_amount": 125.5, "overpaid_amount": 0, "external_resource_url": null, "installment_amount": 0, "financial_institution": null, "payable_deferral_period": null, "bank_transfer_id": 300000001, "transaction_id": "PIXE0000000020261226000000000000"},
 "fee_details": [{"type": "mercadopago_fee", "amount": 0.88, "fee_payer": "collector"}],
 "captured": true,
 "binary_mode": false,
 "card": {},
 "refunds": [],
 "processing_mode": "aggregator",
 "point_of_interaction": {
  "type": "OPENPLATFORM",
  "business_info": {"unit": "online_payments", "sub_unit": "default"},
  "application_data": {"name": null, "version": null},
  "transaction_data": {
   "qr_code": "000201PIX", "qr_code_base64": "aW1n", "ticket_url": "https://example.com/ticket",
   "transaction_id": "PIXE0000000020261226000000000000", "bank_transfer_id": 300000001, "financial_institution": 1, "e2e_id": null,
   "bank_info": {
    "payer": {"account_id": 400000001, "id": null, "long_name": "BANCO FICTICIO S.A.", "account_holder_name": "FULANO FICTICIO", "branch": "0001", "external_account_id": null, "is_end_consumer": false, "identification": {"type": "CPF", "number": "***"}},
    "collector": {"account_id": 500000001, "long_name": "MERCADO PAGO", "account_holder_name": "LOJA FICTICIA", "transfer_account_id": null},
    "is_same_bank_account_owner": false, "origin_bank_id": null, "origin_wallet_id": null
   },
   "infringement_notification": {"type": null, "status": null}
  }
 }
}`

// typeSwaps são os campos que a biblioteca lia com tipo fixo e que o Mercado Pago pode
// mandar de outro jeito. Os de point_of_interaction.transaction_data, transaction_details
// e fee_details só vêm depois do pagamento; o Pix pendente (criado em pix.go com o mesmo
// tipo) passava. Cada um derrubava a leitura inteira com "resposta ilegível".
var typeSwaps = []struct {
	path  string
	value any
}{
	{"point_of_interaction.transaction_data.bank_info.payer.account_id", "400000001"},
	{"point_of_interaction.transaction_data.bank_info.payer.account_id", json.Number("100000000000000000000")},
	{"point_of_interaction.transaction_data.bank_info.collector.account_id", "500000001"},
	{"point_of_interaction.transaction_data.financial_institution", "1"},
	{"point_of_interaction.transaction_data.bank_transfer_id", "300000001"},
	{"point_of_interaction.transaction_data.bank_info.is_same_bank_account_owner", "false"},
	{"transaction_details.bank_transfer_id", "300000001"},
	{"transaction_details.financial_institution", 1},
	{"fee_details", map[string]any{"type": "mercadopago_fee", "amount": 0.88}},
	{"differential_pricing_id", "a1"},
	{"sponsor_id", "1"},
	{"payer.id", 200000001},
	{"additional_info.items.0.quantity", 1},
}

// withValue troca o valor em path (pontos; número é a posição na lista).
func withValue(t *testing.T, body, path string, value any) string {
	t.Helper()
	dec := json.NewDecoder(strings.NewReader(body))
	dec.UseNumber()
	var root any
	if err := dec.Decode(&root); err != nil {
		t.Fatal(err)
	}
	keys := strings.Split(path, ".")
	cur := root
	for i, k := range keys {
		last := i == len(keys)-1
		switch node := cur.(type) {
		case map[string]any:
			if last {
				node[k] = value
			} else {
				cur = node[k]
			}
		case []any:
			n, err := strconv.Atoi(k)
			if err != nil || n >= len(node) {
				t.Fatalf("caminho %s", path)
			}
			if last {
				node[n] = value
			} else {
				cur = node[n]
			}
		default:
			t.Fatalf("caminho %s", path)
		}
	}
	out, err := json.Marshal(root)
	if err != nil {
		t.Fatal(err)
	}
	return string(out)
}

func readWith(t *testing.T, body string) (Payment, error) {
	t.Helper()
	return clientWith(t, reply(200, body)).GetPayment(context.Background(), 140000000001)
}

func wantApprovedPix(t *testing.T, pay Payment) {
	t.Helper()
	want := Payment{
		ID: 140000000001, Status: "approved", StatusDetail: "accredited", ExternalReference: "ord-abc",
		AmountBRL: 125.5, Method: "pix", Type: "bank_transfer", Installments: 1,
		CreatedAt: time.Date(2026, 12, 26, 17, 3, 27, 0, time.UTC), SiteKey: "ord-abc-pix-1",
	}
	if !pay.CreatedAt.Equal(want.CreatedAt) {
		t.Errorf("hora = %v", pay.CreatedAt)
	}
	pay.CreatedAt = want.CreatedAt
	if pay != want {
		t.Errorf("pagamento = %+v\nquero      %+v", pay, want)
	}
}

// P0 #164: o Pix aprovado com um campo de outro tipo é lido. Antes, a biblioteca
// devolvia "resposta ilegível" e o pedido ficava sem baixa.
func TestGetPaymentApprovedPixWithOtherTypes(t *testing.T) {
	var sdk payment.Response
	if err := json.Unmarshal([]byte(approvedPixBody), &sdk); err != nil {
		t.Fatalf("a forma base já quebrava a biblioteca: %v", err)
	}
	pay, err := readWith(t, approvedPixBody)
	if err != nil {
		t.Fatal(err)
	}
	wantApprovedPix(t, pay)
	for _, swap := range typeSwaps {
		t.Run(swap.path, func(t *testing.T) {
			body := withValue(t, approvedPixBody, swap.path, swap.value)
			var old payment.Response
			if kind := netfail.Kind(json.Unmarshal([]byte(body), &old)); kind != "resposta ilegível" {
				t.Fatalf("a biblioteca não quebrava com esta troca: %q", kind)
			}
			pay, err := readWith(t, body)
			if err != nil {
				t.Fatal(err)
			}
			wantApprovedPix(t, pay)
		})
	}
}

// Campo que a loja usa e vem com outro tipo continua erro, e o erro diz qual campo, sem o
// valor (o corpo tem dado do comprador).
func TestGetPaymentNamesTheBrokenFieldOnly(t *testing.T) {
	for path, value := range map[string]any{
		"id":                 "140000000001",
		"status":             1,
		"external_reference": 42,
		"transaction_amount": "125,50",
		"installments":       "1",
	} {
		_, err := readWith(t, withValue(t, approvedPixBody, path, value))
		sameError(t, err, "mercadopago payment 140000000001: resposta ilegível no campo "+path)
		for _, leak := range []string{"125,50", "ord-abc", "comprador", "FULANO"} {
			if err != nil && strings.Contains(err.Error(), leak) {
				t.Errorf("%s: %v", path, err)
			}
		}
	}
}

// A hora e os dados extras não derrubam a leitura: o pagamento aprovado vale mais.
func TestGetPaymentToleratesDateAndMetadata(t *testing.T) {
	for path, value := range map[string]any{
		"date_created": "26/12/2026 13:03",
		"metadata":     []any{"site_key"},
	} {
		pay, err := readWith(t, withValue(t, approvedPixBody, path, value))
		if err != nil || pay.Status != "approved" || pay.ExternalReference != "ord-abc" || pay.AmountBRL != 125.5 {
			t.Errorf("%s: %+v %v", path, pay, err)
		}
	}
}

// A leitura vai direto à API, com GET, o número no caminho e o token no cabeçalho.
func TestGetPaymentRequest(t *testing.T) {
	var got *http.Request
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got = r
		_, _ = w.Write([]byte(approvedPixBody))
	}))
	t.Cleanup(srv.Close)
	c := &Client{token: "TEST-token", apiBase: srv.URL, http: srv.Client()}
	pay, err := c.GetPayment(context.Background(), 140000000001)
	if err != nil {
		t.Fatal(err)
	}
	wantApprovedPix(t, pay)
	if got.Method != http.MethodGet || got.URL.Path != "/v1/payments/140000000001" || got.URL.RawQuery != "" || got.Header.Get("Authorization") != "Bearer TEST-token" {
		t.Fatalf("pedido = %s %s?%s, token %q", got.Method, got.URL.Path, got.URL.RawQuery, got.Header.Get("Authorization"))
	}
}
