package api

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/whatsapp"
)

// Lote 220 (G702): dado de cliente não entra no log nem na nota do pedido. clientText é
// o texto que os serviços de fora devolvem nestes testes, com uma cliente inventada.
const (
	clientPhone = "5562988887777"
	clientText  = "Beatriz Fictícia, " + clientPhone + ", bia.ficticia@example.com, CPF 52998224725, Rua das Acácias Falsas 4321"
)

func noClientData(t *testing.T, where, text string) {
	t.Helper()
	for _, part := range []string{"Beatriz", "Fict", "988887777", "bia.", "example.com", "52998224725", "Acácias", "Ac%C3", "4321"} {
		if strings.Contains(text, part) {
			t.Errorf("%s tem dado da cliente (%q): %s", where, part, text)
		}
	}
}

func TestLote220PhoneOutsidePostSaleStaysOutOfTheLog(t *testing.T) {
	f := postSaleServer(t)
	out := captureStdout(t, func() {
		f.s.receive(whatsapp.Inbound{ID: "wamid.1", From: clientPhone, Name: "Beatriz Fictícia", Text: clientText, At: f.now})
	})
	noClientData(t, "log", out)
	if out != "[POSVENDA] mensagem fora do pós-venda, ignorada\n" {
		t.Fatalf("log = %q", out)
	}
}

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// outsideReplies faz todo serviço de fora responder isto, sem sair para a rede.
func outsideReplies(t *testing.T, status int, body string) {
	t.Helper()
	old := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = old })
	http.DefaultTransport = roundTrip(func(r *http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: status, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(body)), Request: r}, nil
	})
}

func realGateway(t *testing.T) *mercadopago.Client {
	t.Helper()
	gw, err := mercadopago.New("TEST-token")
	if err != nil {
		t.Fatal(err)
	}
	return gw
}

func TestLote220PreferenceRefusalNoteHasNoClientData(t *testing.T) {
	const note = "página de pagamento recusada pelo Mercado Pago, HTTP 400, código invalid_items"
	f := checkoutServer(t)
	f.s.Checkout.Gateway = realGateway(t)
	outsideReplies(t, http.StatusBadRequest, `{"message":"`+clientText+`","error":"invalid_items","cause":[{"code":"`+clientText+`"}]}`)

	rec := f.do(t, http.MethodPost, "/api/orders", validOrderBody(1, 25000), storefrontHeaders())
	if rec.Code != http.StatusBadGateway || strings.TrimSpace(rec.Body.String()) != `{"error":"pagamento indisponível no momento"}` {
		t.Fatalf("resposta = %d %s", rec.Code, rec.Body.String())
	}
	all, err := f.s.Checkout.Orders.List()
	if err != nil || len(all) != 1 || all[0].Status != orders.StatusCancelled {
		t.Fatalf("pedidos = %+v %v", all, err)
	}
	noClientData(t, "nota do pedido", all[0].Notes)
	if !strings.Contains(all[0].Notes, note) {
		t.Fatalf("nota = %q; quero %q", all[0].Notes, note)
	}

	// Se a nota não grava, o mesmo texto vai ao log.
	out := captureStdout(t, func() {
		f.s.abandonOrder(t.Context(), orders.Order{ID: "sumiu", Number: 7}, all[0].Notes)
	})
	noClientData(t, "log", out)
}

func TestLote220PaymentLookupFailureHasNoClientData(t *testing.T) {
	f := checkoutServer(t)
	f.s.Checkout.Gateway = realGateway(t)
	outsideReplies(t, http.StatusNotFound, `{"message":"`+clientText+`"}`)

	var rec *httptest.ResponseRecorder
	out := captureStdout(t, func() { rec = f.webhook(t, "456", testWebhookSecret) })
	// O 500 faz o Mercado Pago mandar o aviso de novo.
	if rec.Code != http.StatusInternalServerError || rec.Body.String() != "mercadopago payment 456: HTTP 404\n" {
		t.Fatalf("aviso = %d %q", rec.Code, rec.Body.String())
	}
	noClientData(t, "log", out)

	o := orders.Order{ID: "abc", Number: 7}
	o.MP.Attempts = []orders.PaymentAttempt{{PaymentID: 456, Status: "pending"}}
	out = captureStdout(t, func() { f.s.checkCard(t.Context(), o) })
	noClientData(t, "log", out)
	if want := "consulta do pagamento 456: mercadopago payment 456: HTTP 404"; !strings.Contains(out, want) {
		t.Fatalf("log = %q; quero %q", out, want)
	}
}

func TestLote220WhatsAppRefusalHasNoClientData(t *testing.T) {
	f := postSaleServer(t)
	o := f.shippedOrder(t, "BR123")
	f.s.PostSale.WhatsApp = whatsapp.New(whatsapp.DefaultBase, "v23.0", "PNID", "tok")
	for body, want := range map[string]string{
		`{"error":{"message":"` + clientText + `","code":131047}}`: "whatsapp: HTTP 400, código 131047",
		clientText:                      "whatsapp: HTTP 400, resposta ilegível",
		`{"para":"` + clientText + `"}`: "whatsapp: HTTP 400, resposta sem mensagem",
	} {
		outsideReplies(t, http.StatusBadRequest, body)
		out := captureStdout(t, func() { f.s.notifyTracking(t.Context(), []orders.Order{o}, f.now) })
		noClientData(t, "log", out)
		if !strings.HasSuffix(out, want+"\n") {
			t.Errorf("log = %q; quero %q", out, want)
		}
	}
}

func TestLote220CardRefusalHasNoClientData(t *testing.T) {
	f, _ := cardServer(t, true, "APP_USR-pub")
	order := createCardOrder(t, f, cardOrderBody())
	f.s.Checkout.Gateway = realGateway(t)
	outsideReplies(t, http.StatusBadRequest, `{"message":"`+clientText+`","cause":[{"code":2067,"description":"`+clientText+`"},{"code":"`+clientText+`"}]}`)

	var rec *httptest.ResponseRecorder
	out := captureStdout(t, func() {
		rec = f.do(t, http.MethodPost, "/api/orders/"+order.ID+"/card", payBody(1), storefrontHeaders())
	})
	// O que o cliente recebe não muda.
	if rec.Code != http.StatusUnprocessableEntity || strings.TrimSpace(rec.Body.String()) != `{"error":"cartao_invalido","mayHaveCharged":false}` {
		t.Fatalf("resposta = %d %s", rec.Code, rec.Body.String())
	}
	noClientData(t, "log", out)
	if !strings.HasSuffix(out, "HTTP 400, código 2067,outro\n") {
		t.Fatalf("log = %q", out)
	}
}
