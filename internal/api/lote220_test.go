package api

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"opdeals/internal/collecta"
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

func TestLote220ArenaSearchStaysOutOfTheLog(t *testing.T) {
	down := httptest.NewServer(nil)
	down.Close()
	s, _ := storefrontServer(t)
	s.adminToken = "secret"
	s.Arena = collecta.New(down.URL, "secret")
	h := s.Handler()
	for target, want := range map[string]string{
		"/api/arena/members?q=" + url.QueryEscape(clientText):                     "[ARENA] GET /members: collecta: falha de conexão\n",
		"/api/arena/members/" + url.PathEscape(clientPhone) + "/statement?q=bia.": "[ARENA] GET /members/{id}/statement: collecta: falha de conexão\n",
	} {
		var rec *httptest.ResponseRecorder
		out := captureStdout(t, func() { rec = arenaRequest(h, http.MethodGet, target, "", "secret") })
		if rec.Code != http.StatusBadGateway {
			t.Errorf("resposta = %d %s", rec.Code, rec.Body.String())
		}
		noClientData(t, "log", out)
		if out != want {
			t.Errorf("log = %q; quero %q", out, want)
		}
	}
}

// O motivo do atendente sai do log e segue guardado na conversa.
func TestLote220DeliveryFailureReasonStaysOutOfTheLog(t *testing.T) {
	fail := func(t *testing.T, f *postSaleFixture, permanent bool) string {
		t.Helper()
		items := f.claim(t).Items
		if len(items) != 1 {
			t.Fatalf("fila = %+v", items)
		}
		return captureStdout(t, func() {
			rec := f.agentPost(t, "/api/postsale/agent/outbox/"+items[0].ID+"/failed", map[string]any{"error": clientText, "permanent": permanent})
			if rec.Code != http.StatusOK {
				t.Errorf("resposta = %d %s", rec.Code, rec.Body.String())
			}
		})
	}
	check := func(t *testing.T, out, want string) {
		t.Helper()
		noClientData(t, "log", out)
		if !strings.Contains(out, want) {
			t.Errorf("log = %q; quero %q", out, want)
		}
	}
	t.Run("rastreio", func(t *testing.T) {
		f := openBotServer(t)
		f.shippedOrder(t, "BR123")
		check(t, fail(t, f, true), "não entregue (definitivo: true)\n")
	})
	t.Run("mensagem", func(t *testing.T) {
		f := openBotServer(t)
		f.approvedOffer(t)
		check(t, fail(t, f, false), "de volta à fila\n")
		if got := f.only(t).Messages[0].Error; got != clientText {
			t.Errorf("motivo guardado = %q", got)
		}
	})
	t.Run("avaliação", func(t *testing.T) {
		f := reviewServer(t, true)
		f.receivedOrder(t, "Cliente", "62999990100", 3*24*time.Hour)
		check(t, fail(t, f, false), "não enviada (")
		asks, err := f.s.PostSale.Reviews.List()
		if err != nil || len(asks) != 1 {
			t.Fatalf("avaliações = %+v %v", asks, err)
		}
		for _, ask := range asks {
			if ask.Error != clientText {
				t.Errorf("motivo guardado = %q", ask.Error)
			}
		}
	})
}

func TestLote220CouponFailureHasNoClientData(t *testing.T) {
	for _, tc := range []struct {
		name       string
		status     int
		body, note string
		code       int
	}{
		{"recusado", http.StatusConflict, `{"message":"` + clientText + `"}`, "cupom recusado: collecta: HTTP 409", http.StatusConflict},
		{"fora do ar", http.StatusBadGateway, clientText, "cupom recusado: collecta: HTTP 502", http.StatusBadGateway},
		{"ilegível", http.StatusOK, clientText, "cupom recusado: collecta: HTTP 200, resposta ilegível", http.StatusBadGateway},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f, _ := couponServer(t)
			f.s.Checkout.Coupons = collecta.New("https://collecta.test", "secret")
			outsideReplies(t, tc.status, tc.body)
			var rec *httptest.ResponseRecorder
			out := captureStdout(t, func() {
				rec = f.do(t, http.MethodPost, "/api/orders", couponBody(1, 25000, "c1"), storefrontHeaders())
			})
			if rec.Code != tc.code {
				t.Fatalf("resposta = %d %s", rec.Code, rec.Body.String())
			}
			// A mensagem da recusa segue na resposta a quem está comprando.
			if tc.code == http.StatusConflict && !strings.Contains(rec.Body.String(), clientText) {
				t.Errorf("resposta mudou: %s", rec.Body.String())
			}
			all, err := f.s.Checkout.Orders.List()
			if err != nil || len(all) != 1 || all[0].Status != orders.StatusCancelled {
				t.Fatalf("pedidos = %+v %v", all, err)
			}
			noClientData(t, "log", out)
			noClientData(t, "nota do pedido", all[0].Notes)
			if !strings.Contains(all[0].Notes, tc.note) {
				t.Errorf("nota = %q; quero %q", all[0].Notes, tc.note)
			}
		})
	}
}

func TestLote220NtfyFailureHidesTheTopic(t *testing.T) {
	const topic = "topico-inventado"
	old := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = old })
	asked := ""
	http.DefaultTransport = roundTrip(func(r *http.Request) (*http.Response, error) {
		asked = r.URL.String()
		return nil, errors.New("dial " + r.URL.String())
	})
	for bad, want := range map[string]string{topic: "falha de conexão", topic + "\x7f": "endereço inválido"} {
		if err := sendNtfy(bad, "título", clientText); err == nil || err.Error() != want {
			t.Errorf("err = %v; quero %s", err, want)
		}
	}
	if asked != "https://ntfy.sh/"+topic {
		t.Errorf("endereço chamado = %q", asked)
	}
}
