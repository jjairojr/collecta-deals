package api

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"opdeals/internal/orders"
)

// G922: o corpo do aviso do Mercado Pago tem teto. Corpo grande demais ou que não é
// JSON segue como antes (vale o que veio na consulta) e deixa 1 linha no log, só com
// os tamanhos. O código de resposta ao Mercado Pago não muda em nenhum caso.

// noticeBody é um aviso de pagamento com exatamente size bytes. O enchimento leva um
// texto marcado, para o teste ver que nada do corpo vai para o log.
func noticeBody(t *testing.T, id string, size int) []byte {
	t.Helper()
	head := fmt.Sprintf(`{"type":"payment","action":"payment.updated","data":{"id":%q},"pad":"`, id)
	tail := `"}`
	n := size - len(head) - len(tail)
	if n < 0 {
		t.Fatalf("size %d pequeno demais", size)
	}
	return []byte(head + strings.Repeat("conteudo-do-corpo-", n/18+1)[:n] + tail)
}

// sendNotice manda o aviso com o corpo cru e a assinatura do número sigID.
func (f *checkoutFixture) sendNotice(t *testing.T, query string, body []byte, sigID string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/api/orders/mp-webhook"+query, bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-signature", signature(sigID, "req-1", testWebhookSecret))
	req.Header.Set("x-request-id", "req-1")
	rec := httptest.NewRecorder()
	f.s.Handler().ServeHTTP(rec, req)
	return rec
}

func TestMPWebhookBodyLimit(t *testing.T) {
	if mpWebhookMaxBody != 64<<10 {
		t.Fatalf("teto = %d", mpWebhookMaxBody)
	}
	const query = "?type=payment&data.id=7"
	cases := []struct {
		name  string
		query string
		body  func(t *testing.T) []byte
		code  int
		paid  bool
		log   string // trecho da linha do corpo; "" = nenhuma linha sobre o corpo
	}{
		{"aviso normal", query, func(t *testing.T) []byte { return noticeBody(t, "7", 181) }, 200, true, ""},
		{"no teto, tudo só no corpo", "", func(t *testing.T) []byte { return noticeBody(t, "7", mpWebhookMaxBody) }, 200, true, ""},
		{"acima do teto, com a consulta", query, func(t *testing.T) []byte { return noticeBody(t, "7", mpWebhookMaxBody+1) }, 200, true,
			"aviso do pagamento: corpo acima de 64 KB, ignorado (lidos 65536 bytes, Content-Length 65537)"},
		// O único caso que muda: hoje o servidor leria o corpo inteiro. O Mercado Pago
		// não manda aviso assim (o dele tem uns 200 bytes); a resposta segue 200.
		{"acima do teto, tudo só no corpo", "", func(t *testing.T) []byte { return noticeBody(t, "7", mpWebhookMaxBody+1) }, 200, false,
			"corpo acima de 64 KB, ignorado (lidos 65536 bytes, Content-Length 65537)"},
		{"não é JSON, com a consulta", query, func(*testing.T) []byte { return []byte("conteudo-do-corpo {") }, 200, true,
			"aviso do pagamento: corpo inválido (19 bytes, Content-Length 19)"},
		{"não é JSON, sem a consulta", "", func(*testing.T) []byte { return []byte("conteudo-do-corpo {") }, 200, false,
			"corpo inválido (19 bytes, Content-Length 19)"},
		// Campo com tipo errado não apaga os outros, como hoje: o tipo vem do corpo.
		{"número do corpo com tipo errado", "?id=7", func(*testing.T) []byte { return []byte(`{"type":"payment","data":{"id":7}}`) }, 200, true,
			"corpo inválido (34 bytes, Content-Length 34)"},
		// O que vem depois do JSON é ignorado, como hoje.
		{"sobra depois do JSON", "", func(*testing.T) []byte { return []byte(`{"type":"payment","data":{"id":"7"}} conteudo-do-corpo`) }, 200, true, ""},
		{"corpo vazio, com a consulta", query, func(*testing.T) []byte { return nil }, 200, true, ""},
		{"corpo vazio, sem a consulta", "", func(*testing.T) []byte { return nil }, 200, false, ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f := checkoutServer(t)
			o := f.createOrder(t)
			f.gw.payments[7] = cardPayment(7, o.ID, "approved", "accredited", 1)
			body := c.body(t)
			var rec *httptest.ResponseRecorder
			log := logOf(t, func() { rec = f.sendNotice(t, c.query, body, "7") })
			t.Logf("código %d, pago %v", rec.Code, f.order(t, o.ID).Status == orders.StatusPaid)
			if rec.Code != c.code {
				t.Errorf("código %d, quer %d (%s)", rec.Code, c.code, rec.Body.String())
			}
			if paid := f.order(t, o.ID).Status == orders.StatusPaid; paid != c.paid {
				t.Errorf("pago = %v, quer %v", paid, c.paid)
			}
			lines := strings.Count(log, "corpo")
			switch {
			case c.log == "" && lines != 0:
				t.Errorf("log sobre o corpo sem motivo: %q", log)
			case c.log != "" && (lines != 1 || !strings.Contains(log, c.log)):
				t.Errorf("log = %q, quer 1 linha com %q", log, c.log)
			}
			if strings.Contains(log, "conteudo-do") {
				t.Errorf("conteúdo do corpo no log: %q", log)
			}
		})
	}
}

// Corpo ruim não muda as recusas: assinatura errada segue 401, número que não é número
// segue 400, e um tópico que não é pagamento segue 200.
func TestMPWebhookBadBodyKeepsRefusals(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	f.gw.payments[7] = cardPayment(7, o.ID, "approved", "accredited", 1)
	big := noticeBody(t, "7", mpWebhookMaxBody+1)
	bad := []byte("conteudo-do-corpo {")
	cases := []struct {
		name  string
		query string
		body  []byte
		sigID string
		code  int
	}{
		{"acima do teto, assinatura errada", "?type=payment&data.id=7", big, "8", http.StatusUnauthorized},
		{"não é JSON, assinatura errada", "?type=payment&data.id=7", bad, "8", http.StatusUnauthorized},
		{"acima do teto, número inválido", "?type=payment&data.id=x", big, "x", http.StatusBadRequest},
		{"não é JSON, número inválido", "?type=payment&data.id=x", bad, "x", http.StatusBadRequest},
		{"acima do teto, outro tópico", "?type=merchant_order&data.id=7", big, "7", http.StatusOK},
		{"não é JSON, outro tópico", "?type=merchant_order&data.id=7", bad, "7", http.StatusOK},
	}
	for _, c := range cases {
		var rec *httptest.ResponseRecorder
		log := logOf(t, func() { rec = f.sendNotice(t, c.query, c.body, c.sigID) })
		t.Logf("%s: código %d", c.name, rec.Code)
		if rec.Code != c.code {
			t.Errorf("%s: código %d, quer %d", c.name, rec.Code, c.code)
		}
		if strings.Count(log, "corpo") != 1 || strings.Contains(log, "conteudo-do") {
			t.Errorf("%s: log = %q", c.name, log)
		}
	}
	if got := f.order(t, o.ID); got.Status != orders.StatusPending || len(got.MP.Attempts) != 0 {
		t.Fatalf("aviso recusado mudou o pedido: %+v", got.MP)
	}
}

type brokenRead struct{}

func (brokenRead) Read([]byte) (int, error) { return 0, errors.New("conexão caiu") }

// Leitura que quebra depois de um aviso inteiro: o aviso vale, como hoje, e fica a
// linha no log.
func TestMPWebhookBrokenReadKeepsNotice(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	f.gw.payments[7] = cardPayment(7, o.ID, "approved", "accredited", 1)
	body := io.MultiReader(strings.NewReader(`{"type":"payment","data":{"id":"7"}}`), brokenRead{})
	req := httptest.NewRequest(http.MethodPost, "/api/orders/mp-webhook", body)
	req.Header.Set("x-signature", signature("7", "req-1", testWebhookSecret))
	req.Header.Set("x-request-id", "req-1")
	rec := httptest.NewRecorder()
	log := logOf(t, func() { f.s.Handler().ServeHTTP(rec, req) })
	if rec.Code != http.StatusOK || f.order(t, o.ID).Status != orders.StatusPaid {
		t.Fatalf("código %d, pedido %s", rec.Code, f.order(t, o.ID).Status)
	}
	if strings.Count(log, "corpo") != 1 || !strings.Contains(log, "corpo inválido (36 bytes, Content-Length -1)") {
		t.Fatalf("log = %q", log)
	}
}
