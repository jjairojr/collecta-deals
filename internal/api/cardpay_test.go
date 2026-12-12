package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"testing"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// cardGatewayFake é o fakeGateway com o pagamento com cartão no site.
type cardGatewayFake struct {
	*fakeGateway
	cmu     sync.Mutex
	inputs  []mercadopago.CardPaymentInput
	reply   func(in mercadopago.CardPaymentInput) (mercadopago.CardPayment, error)
	counter int64
}

func (g *cardGatewayFake) CreateCardPayment(ctx context.Context, in mercadopago.CardPaymentInput) (mercadopago.CardPayment, error) {
	g.cmu.Lock()
	defer g.cmu.Unlock()
	g.inputs = append(g.inputs, in)
	g.counter++
	if g.reply != nil {
		pay, err := g.reply(in)
		return pay, errors.Join(err, ctx.Err())
	}
	return mercadopago.CardPayment{Payment: mercadopago.Payment{
		ID: 900 + g.counter, Status: "approved", StatusDetail: "accredited", ExternalReference: in.OrderID,
		AmountBRL: in.AmountBRL, Method: in.PaymentMethodID, Type: "credit_card", Installments: in.Installments,
	}}, nil
}

func cardServer(t *testing.T, on bool, publicKey string) (*checkoutFixture, *cardGatewayFake) {
	t.Helper()
	f := checkoutServer(t)
	gw := &cardGatewayFake{fakeGateway: f.gw}
	f.s.Checkout.Gateway = gw
	f.s.Checkout.CardInSite = on
	f.s.Checkout.CardPublicKey = publicKey
	return f, gw
}

func cardOrderBody() map[string]interface{} {
	b := validOrderBody(2, 25000)
	b["paymentMethod"] = "card"
	b["lines"] = []map[string]interface{}{{"sku": teachSKU, "qty": 2, "unitCents": 25000, "cardCents": 28750}}
	b["deviceId"] = "armor.device"
	return b
}

type createReply struct {
	ID        string    `json:"id"`
	InitPoint string    `json:"initPoint"`
	CardForm  *cardForm `json:"cardForm"`
}

func createCardOrder(t *testing.T, f *checkoutFixture, body map[string]interface{}) createReply {
	t.Helper()
	rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("create: %d %s", rec.Code, rec.Body.String())
	}
	var out createReply
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func payBody(installments int) map[string]interface{} {
	return payToken("tok-1", installments)
}

func payToken(token string, installments int) map[string]interface{} {
	return map[string]interface{}{
		"token": token, "paymentMethodId": "master", "issuerId": "24", "installments": installments,
		"identification": map[string]string{"type": "CPF", "number": "123.456.789-09"},
		"deviceId":       "armor.device", "ipAddress": "200.1.2.3",
	}
}

func TestCardInSiteOffKeepsCheckoutPro(t *testing.T) {
	for _, tc := range []struct {
		name string
		on   bool
		key  string
	}{{"desligada", false, "APP_USR-pub"}, {"sem public key", true, ""}} {
		t.Run(tc.name, func(t *testing.T) {
			f, gw := cardServer(t, tc.on, tc.key)
			out := createCardOrder(t, f, cardOrderBody())
			if out.CardForm != nil || out.InitPoint == "" {
				t.Fatalf("create = %+v", out)
			}
			rec := f.do(t, http.MethodPost, "/api/orders/"+out.ID+"/card", payBody(1), storefrontHeaders())
			if rec.Code != http.StatusNotFound || len(gw.inputs) != 0 {
				t.Fatalf("card: %d %s", rec.Code, rec.Body.String())
			}
		})
	}
}

func TestCardInSiteApprovedSellsOnce(t *testing.T) {
	f, gw := cardServer(t, true, "APP_USR-pub")
	out := createCardOrder(t, f, cardOrderBody())
	if out.CardForm == nil || out.CardForm.PublicKey != "APP_USR-pub" || out.CardForm.AmountBRL != 587 || out.CardForm.MaxInstallments != 6 || out.InitPoint == "" {
		t.Fatalf("create = %+v / %+v", out, out.CardForm)
	}
	if rec := f.do(t, http.MethodPost, "/api/orders/"+out.ID+"/card", payBody(1), nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("sem token da loja: %d", rec.Code)
	}
	rec := f.do(t, http.MethodPost, "/api/orders/"+out.ID+"/card", payBody(12), storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("card: %d %s", rec.Code, rec.Body.String())
	}
	var reply map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &reply)
	if reply["status"] != "approved" || reply["challenge"] != nil {
		t.Fatalf("reply = %v", reply)
	}
	in := gw.inputs[0]
	if in.AmountBRL != 587 || in.Installments != 6 || in.IdempotencyKey != cardKey(out.ID, "tok-1") || in.DeviceID != "armor.device" || in.IPAddress != "200.1.2.3" {
		t.Fatalf("input = %+v", in)
	}
	if in.Payer.Email != "ana@example.com" || in.Payer.CPF != "52998224725" || in.DocType != "CPF" || in.DocNumber != "12345678909" {
		t.Fatalf("payer = %+v doc %s %s", in.Payer, in.DocType, in.DocNumber)
	}
	if len(in.Items) != 2 || in.Items[0].Category != mercadopago.CategoryCollectibles || in.Address.ZipCode != "04538132" || in.NotificationURL != "https://api.test/api/orders/mp-webhook" {
		t.Fatalf("itens/endereço = %+v %+v", in.Items, in.Address)
	}
	o, _ := f.s.Checkout.Orders.Get(out.ID)
	if o.Status != orders.StatusPaid || o.MP.PaymentID != 901 || o.MP.SiteCardTries != 1 || len(o.MP.Attempts) != 1 {
		t.Fatalf("pedido = %s %+v", o.Status, o.MP)
	}
	if sold := f.soldTrades(t); len(sold) == 0 {
		t.Fatal("estoque não baixou")
	}
	// Já pago: outro toque não cobra de novo.
	rec = f.do(t, http.MethodPost, "/api/orders/"+out.ID+"/card", payToken("tok-2", 1), storefrontHeaders())
	if rec.Code != http.StatusOK || len(gw.inputs) != 1 {
		t.Fatalf("segundo envio: %d %s, chamadas %d", rec.Code, rec.Body.String(), len(gw.inputs))
	}
}

func TestCardInSiteRejectedThenApproved(t *testing.T) {
	f, gw := cardServer(t, true, "APP_USR-pub")
	gw.reply = func(in mercadopago.CardPaymentInput) (mercadopago.CardPayment, error) {
		status, detail := "rejected", "cc_rejected_high_risk"
		if len(gw.inputs) > 1 {
			status, detail = "approved", "accredited"
		}
		return mercadopago.CardPayment{Payment: mercadopago.Payment{ID: 700 + int64(len(gw.inputs)), Status: status, StatusDetail: detail, ExternalReference: in.OrderID, AmountBRL: in.AmountBRL}}, nil
	}
	out := createCardOrder(t, f, cardOrderBody())
	rec := f.do(t, http.MethodPost, "/api/orders/"+out.ID+"/card", payBody(1), storefrontHeaders())
	var reply map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &reply)
	if rec.Code != http.StatusOK || reply["status"] != "rejected" || reply["statusDetail"] != "cc_rejected_high_risk" {
		t.Fatalf("recusa: %d %v", rec.Code, reply)
	}
	if o, _ := f.s.Checkout.Orders.Get(out.ID); o.Status != orders.StatusFailed {
		t.Fatalf("depois da recusa = %s", o.Status)
	}
	rec = f.do(t, http.MethodPost, "/api/orders/"+out.ID+"/card", payToken("tok-2", 1), storefrontHeaders())
	if rec.Code != http.StatusOK || len(gw.inputs) != 2 || gw.inputs[1].IdempotencyKey == gw.inputs[0].IdempotencyKey {
		t.Fatalf("segunda: %d %s", rec.Code, rec.Body.String())
	}
	if o, _ := f.s.Checkout.Orders.Get(out.ID); o.Status != orders.StatusPaid || len(o.MP.Attempts) != 2 {
		t.Fatalf("depois da aprovação = %s %+v", o.Status, o.MP.Attempts)
	}
}

func TestCardInSiteChallengeKeepsPending(t *testing.T) {
	f, gw := cardServer(t, true, "APP_USR-pub")
	gw.reply = func(in mercadopago.CardPaymentInput) (mercadopago.CardPayment, error) {
		return mercadopago.CardPayment{
			Payment:      mercadopago.Payment{ID: 55, Status: "pending", StatusDetail: "pending_challenge", ExternalReference: in.OrderID, AmountBRL: in.AmountBRL},
			ChallengeURL: "https://acs.test/challenge", ChallengeCreq: "creq-1",
		}, nil
	}
	out := createCardOrder(t, f, cardOrderBody())
	rec := f.do(t, http.MethodPost, "/api/orders/"+out.ID+"/card", payBody(1), storefrontHeaders())
	var reply struct {
		Status    string            `json:"status"`
		Challenge map[string]string `json:"challenge"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &reply)
	if reply.Status != "pending" || reply.Challenge["url"] != "https://acs.test/challenge" || reply.Challenge["creq"] != "creq-1" {
		t.Fatalf("reply = %s", rec.Body.String())
	}
	if o, _ := f.s.Checkout.Orders.Get(out.ID); o.Status != orders.StatusPending || o.MP.PaymentID != 55 {
		t.Fatalf("pedido = %s %+v", o.Status, o.MP)
	}
}

func TestCardInSiteLimitsAndRejections(t *testing.T) {
	f, gw := cardServer(t, true, "APP_USR-pub")
	gw.reply = func(in mercadopago.CardPaymentInput) (mercadopago.CardPayment, error) {
		return mercadopago.CardPayment{Payment: mercadopago.Payment{ID: 300 + int64(len(gw.inputs)), Status: "rejected", StatusDetail: "cc_rejected_other_reason", ExternalReference: in.OrderID}}, nil
	}
	out := createCardOrder(t, f, cardOrderBody())
	for i := 0; i < maxSiteCardTries; i++ {
		if rec := f.do(t, http.MethodPost, "/api/orders/"+out.ID+"/card", payToken(fmt.Sprint("tok-", i), 1), storefrontHeaders()); rec.Code != http.StatusOK {
			t.Fatalf("envio %d: %d", i+1, rec.Code)
		}
	}
	if rec := f.do(t, http.MethodPost, "/api/orders/"+out.ID+"/card", payToken("tok-a-mais", 1), storefrontHeaders()); rec.Code != http.StatusTooManyRequests || len(gw.inputs) != maxSiteCardTries {
		t.Fatalf("acima do limite: %d, chamadas %d", rec.Code, len(gw.inputs))
	}

	bad := payBody(1)
	bad["paymentMethodId"] = "visa; drop"
	if rec := f.do(t, http.MethodPost, "/api/orders/"+out.ID+"/card", bad, storefrontHeaders()); rec.Code != http.StatusBadRequest {
		t.Fatalf("bandeira inválida: %d", rec.Code)
	}
	if rec := f.do(t, http.MethodPost, "/api/orders/0000000000000000/card", payBody(1), storefrontHeaders()); rec.Code != http.StatusNotFound {
		t.Fatalf("pedido inexistente: %d", rec.Code)
	}

	// Pedido no Pix não abre cartão no site.
	f2, gw2 := cardServer(t, true, "APP_USR-pub")
	pix := cardOrderBody()
	pix["paymentMethod"] = "pix"
	outPix := createCardOrder(t, f2, pix)
	if outPix.CardForm != nil {
		t.Fatalf("pix com formulário: %+v", outPix.CardForm)
	}
	if rec := f2.do(t, http.MethodPost, "/api/orders/"+outPix.ID+"/card", payBody(1), storefrontHeaders()); rec.Code != http.StatusConflict || len(gw2.inputs) != 0 {
		t.Fatalf("pix: %d", rec.Code)
	}

	// Recusa na validação do Mercado Pago (token vencido): 422, pedido segue aberto.
	f3, gw3 := cardServer(t, true, "APP_USR-pub")
	gw3.reply = func(mercadopago.CardPaymentInput) (mercadopago.CardPayment, error) {
		return mercadopago.CardPayment{}, mercadopago.ErrCardRequest
	}
	out3 := createCardOrder(t, f3, cardOrderBody())
	if rec := f3.do(t, http.MethodPost, "/api/orders/"+out3.ID+"/card", payBody(1), storefrontHeaders()); rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("token vencido: %d", rec.Code)
	}
	if o, _ := f3.s.Checkout.Orders.Get(out3.ID); o.Status != orders.StatusPending {
		t.Fatalf("pedido depois do 422 = %s", o.Status)
	}
}

func TestStorefrontSaysWhenTheCardIsPaidInSite(t *testing.T) {
	for _, tc := range []struct {
		name string
		on   bool
		key  string
		want bool
	}{
		{"ligado", true, "APP_USR-pub", true},
		{"desligado", false, "APP_USR-pub", false},
		{"sem chave pública", true, "", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f, _ := cardServer(t, tc.on, tc.key)
			rec := f.do(t, http.MethodGet, "/api/storefront", nil, storefrontHeaders())
			var out struct {
				CardInSite bool `json:"cardInSite"`
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
				t.Fatal(err)
			}
			if out.CardInSite != tc.want {
				t.Fatalf("cardInSite = %v", out.CardInSite)
			}
			if tc.key != "" && strings.Contains(rec.Body.String(), tc.key) {
				t.Fatal("a chave não vai no catálogo")
			}
		})
	}
}
