package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
)

// G901: o criar pedido lê no máximo 16 KB, como o cartão, e responde a corpo
// quebrado ou grande demais só com "pedido inválido", sem o texto do Go.

const g901BadOrder = `{"error":"pedido inválido"}` + "\n"

// postOrderRaw manda os bytes como vieram, sem passar pelo json do teste.
func (f *checkoutFixture) postOrderRaw(t *testing.T, body []byte) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/api/orders", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	for k, v := range storefrontHeaders() {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	f.s.Handler().ServeHTTP(rec, req)
	return rec
}

// paddedOrder devolve um pedido válido com espaços NA FRENTE até somar size bytes.
// Os espaços ficam antes do objeto para que o leitor de JSON precise ler todos.
func paddedOrder(t *testing.T, size int) []byte {
	t.Helper()
	b, err := json.Marshal(validOrderBody(2, 25000))
	if err != nil {
		t.Fatal(err)
	}
	if size < len(b) {
		t.Fatalf("pedido de %d bytes não cabe em %d", len(b), size)
	}
	return append(bytes.Repeat([]byte(" "), size-len(b)), b...)
}

func wantNoOrder(t *testing.T, f *checkoutFixture) {
	t.Helper()
	list, err := f.s.Checkout.Orders.List()
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 0 || len(f.gw.prefs) != 0 {
		t.Fatalf("nenhum pedido nem preferência esperados: %d pedidos, %d preferências", len(list), len(f.gw.prefs))
	}
}

func wantBadOrder(t *testing.T, rec *httptest.ResponseRecorder) {
	t.Helper()
	if rec.Code != http.StatusBadRequest || rec.Body.String() != g901BadOrder {
		t.Fatalf("quer 400 %q, veio %d %q", g901BadOrder, rec.Code, rec.Body.String())
	}
}

func TestOrderCreateBodyAtLimitIsAccepted(t *testing.T) {
	f := checkoutServer(t)
	body := paddedOrder(t, orderCreateMaxBody)
	if len(body) != 16<<10 {
		t.Fatalf("corpo de %d bytes, quer %d", len(body), 16<<10)
	}
	rec := f.postOrderRaw(t, body)
	if rec.Code != http.StatusOK {
		t.Fatalf("16 KB exatos: quer 200, veio %d %s", rec.Code, rec.Body.String())
	}
}

func TestOrderCreateBodyOverLimitIsRefused(t *testing.T) {
	f := checkoutServer(t)
	rec := f.postOrderRaw(t, paddedOrder(t, 16<<10+1))
	wantBadOrder(t, rec)
	if strings.Contains(rec.Body.String(), "too large") {
		t.Fatalf("resposta com o texto do Go: %q", rec.Body.String())
	}
	wantNoOrder(t, f)
}

func TestOrderCreateBrokenJSONHasNoGoText(t *testing.T) {
	for name, body := range map[string]string{
		"quebrado":      `{"lines": [`,
		"lixo":          `não é json`,
		"tipo errado":   `{"lines": "x"}`,
		"vazio":         ``,
		"campo inteiro": `{"shipping": {"serviceID": "17"}}`,
	} {
		t.Run(name, func(t *testing.T) {
			f := checkoutServer(t)
			wantBadOrder(t, f.postOrderRaw(t, []byte(body)))
			wantNoOrder(t, f)
		})
	}
}

// Um carrinho grande de verdade cabe com folga: 60 linhas com SKU longo (o maior
// pedido gravado tem 33) chegam ao passo das linhas, e não ao limite do corpo.
func TestOrderCreateBigCartFitsLimit(t *testing.T) {
	f := checkoutServer(t)
	b := validOrderBody(1, 25000)
	lines := make([]map[string]interface{}, 60)
	for i := range lines {
		lines[i] = map[string]interface{}{
			"sku": fmt.Sprintf("single|pokemon|nome de carta bem comprido para o teste %02d|sv8-%03d|pt|nm", i, i), "qty": 1, "unitCents": 25000, "cardCents": 27500,
		}
	}
	b["lines"] = lines
	b["ads"] = map[string]string{"userAgent": strings.Repeat("Mozilla/5.0 ", 40), "fbp": "fb.1.1700000000000.123456789", "fbc": "fb.1.1700000000000.abcdef"}
	raw, err := json.Marshal(b)
	if err != nil {
		t.Fatal(err)
	}
	if len(raw) > 12<<10 {
		t.Fatalf("o carrinho do teste ficou com %d bytes; quer até 12 KB para mostrar a folga", len(raw))
	}
	t.Logf("carrinho de 60 linhas: %d bytes", len(raw))
	rec := f.postOrderRaw(t, raw)
	if rec.Code == http.StatusOK || strings.Contains(rec.Body.String(), "pedido inválido") {
		t.Fatalf("quer recusa pelas linhas (SKU que não existe), não pelo limite: %d %s", rec.Code, rec.Body.String())
	}
}

// O corpo grande demais deixa 1 linha no log, só com os tamanhos. O pedido traz
// nome, CPF, e-mail e endereço ANTES do excesso, para o leitor passar por eles.
func TestOrderCreateBodyOverLimitLogsOnlySizes(t *testing.T) {
	line := regexp.MustCompile(`^\[CHECKOUT\] criar pedido: corpo acima de 16 KB \(lidos (\d+) bytes, Content-Length (\d+)\)\n$`)
	f := checkoutServer(t)
	b := validOrderBody(2, 25000)
	b["address"].(map[string]string)["complement"] = "Bloco secreto " + strings.Repeat("a", 17<<10)
	raw, err := json.Marshal(b)
	if err != nil {
		t.Fatal(err)
	}
	var rec *httptest.ResponseRecorder
	log := captureStdout(t, func() { rec = f.postOrderRaw(t, raw) })
	wantBadOrder(t, rec)
	wantNoOrder(t, f)
	m := line.FindStringSubmatch(log)
	if m == nil {
		t.Fatalf("quer 1 linha só com os tamanhos, veio %q", log)
	}
	if m[1] != fmt.Sprint(16<<10+1) || m[2] != fmt.Sprint(len(raw)) {
		t.Fatalf("tamanhos: lidos %s (quer %d), Content-Length %s (quer %d)", m[1], 16<<10+1, m[2], len(raw))
	}
	checkNoPrivate(t, log)
	for _, part := range []string{"Bloco secreto", "aaaa", "Ana", "São Paulo", "Itaim", "{", "\""} {
		if strings.Contains(log, part) {
			t.Fatalf("o log leva %q do corpo: %q", part, log)
		}
	}

	// JSON quebrado e pequeno não é corpo grande: nada no log.
	if log := captureStdout(t, func() { wantBadOrder(t, f.postOrderRaw(t, []byte(`{"lines": [`))) }); log != "" {
		t.Fatalf("JSON quebrado não deve ir ao log como corpo grande: %q", log)
	}
}
