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

// G910: a cotação e o PATCH do painel leem o corpo com limite, como o criar pedido
// (G901), e respondem a corpo quebrado ou grande demais sem o texto do Go.

const g910BadQuote = `{"error":"cotação inválida"}` + "\n"
const g910BadPatch = "alteração inválida\n"

// sendRaw manda os bytes como vieram, sem passar pelo json do teste.
func (f *checkoutFixture) sendRaw(t *testing.T, method, path string, body []byte, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	f.s.Handler().ServeHTTP(rec, req)
	return rec
}

// padded põe espaços NA FRENTE do JSON até somar size bytes, para o leitor ler todos.
func padded(t *testing.T, v any, size int) []byte {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	if size < len(b) {
		t.Fatalf("corpo de %d bytes não cabe em %d", len(b), size)
	}
	return append(bytes.Repeat([]byte(" "), size-len(b)), b...)
}

func (f *checkoutFixture) quoteRaw(t *testing.T, body []byte) *httptest.ResponseRecorder {
	return f.sendRaw(t, http.MethodPost, "/api/shipping/quote", body, storefrontHeaders())
}

func TestQuoteBodyAtLimitIsAccepted(t *testing.T) {
	f := checkoutServer(t)
	body := padded(t, quoteBody("01310-100", 1), quoteMaxBody)
	if len(body) != 16<<10 {
		t.Fatalf("corpo de %d bytes, quer %d", len(body), 16<<10)
	}
	if rec := f.quoteRaw(t, body); rec.Code != http.StatusOK {
		t.Fatalf("16 KB exatos: quer 200, veio %d %s", rec.Code, rec.Body.String())
	}
}

// Acima do limite: 400 genérico e 1 linha no log, só com os tamanhos.
func TestQuoteBodyOverLimitIsRefused(t *testing.T) {
	line := regexp.MustCompile(`^\[CHECKOUT\] cotação: corpo acima de 16 KB \(lidos (\d+) bytes, Content-Length (\d+)\)\n$`)
	f := checkoutServer(t)
	b := quoteBody("01310-100", 1)
	b["collectaUserId"] = "conta secreta " + strings.Repeat("a", 17<<10)
	raw, err := json.Marshal(b)
	if err != nil {
		t.Fatal(err)
	}
	var rec *httptest.ResponseRecorder
	log := captureStdout(t, func() { rec = f.quoteRaw(t, raw) })
	if rec.Code != http.StatusBadRequest || rec.Body.String() != g910BadQuote {
		t.Fatalf("quer 400 %q, veio %d %q", g910BadQuote, rec.Code, rec.Body.String())
	}
	m := line.FindStringSubmatch(log)
	if m == nil {
		t.Fatalf("quer 1 linha só com os tamanhos, veio %q", log)
	}
	if m[1] != fmt.Sprint(16<<10+1) || m[2] != fmt.Sprint(len(raw)) {
		t.Fatalf("tamanhos: lidos %s (quer %d), Content-Length %s (quer %d)", m[1], 16<<10+1, m[2], len(raw))
	}
	if strings.Contains(log, "conta secreta") || strings.Contains(log, "01310") {
		t.Fatalf("o log leva o corpo: %q", log)
	}
}

func TestQuoteBrokenJSONHasNoGoText(t *testing.T) {
	for name, body := range map[string]string{
		"quebrado":    `{"lines": [`,
		"lixo":        `não é json`,
		"tipo errado": `{"lines": "x"}`,
		"vazio":       ``,
	} {
		t.Run(name, func(t *testing.T) {
			f := checkoutServer(t)
			var rec *httptest.ResponseRecorder
			log := captureStdout(t, func() { rec = f.quoteRaw(t, []byte(body)) })
			if rec.Code != http.StatusBadRequest || rec.Body.String() != g910BadQuote {
				t.Fatalf("quer 400 %q, veio %d %q", g910BadQuote, rec.Code, rec.Body.String())
			}
			if strings.Contains(log, "corpo acima") {
				t.Fatalf("JSON quebrado não é corpo grande: %q", log)
			}
		})
	}
}

func (f *checkoutFixture) patchRaw(t *testing.T, id string, body []byte) *httptest.ResponseRecorder {
	return f.sendRaw(t, http.MethodPatch, "/api/orders/"+id, body, adminHeaders)
}

// Uma nota longa (256 KB de corpo) ainda é gravada.
func TestOrderPatchBodyAtLimitIsAccepted(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	note := strings.Repeat("nota longa ", (orderPatchMaxBody-64)/11)
	body := padded(t, map[string]string{"notes": note}, orderPatchMaxBody)
	if len(body) != 256<<10 {
		t.Fatalf("corpo de %d bytes, quer %d", len(body), 256<<10)
	}
	if rec := f.patchRaw(t, o.ID, body); rec.Code != http.StatusOK {
		t.Fatalf("256 KB exatos: quer 200, veio %d %.200s", rec.Code, rec.Body.String())
	}
	if got := f.order(t, o.ID); got.Notes != strings.TrimSpace(note) {
		t.Fatalf("nota não gravada: %d letras", len(got.Notes))
	}
}

// Acima do limite: 400 genérico, o pedido igual e 1 linha no log, só com os tamanhos.
func TestOrderPatchBodyOverLimitIsRefused(t *testing.T) {
	line := regexp.MustCompile(`^\[CHECKOUT\] mudar pedido: corpo acima de 256 KB \(lidos (\d+) bytes, Content-Length (\d+)\)\n$`)
	f := checkoutServer(t)
	o := f.createOrder(t)
	before := f.order(t, o.ID)
	raw := padded(t, map[string]string{"notes": "nota secreta", "status": "cancelled"}, orderPatchMaxBody+1)
	var rec *httptest.ResponseRecorder
	log := captureStdout(t, func() { rec = f.patchRaw(t, o.ID, raw) })
	if rec.Code != http.StatusBadRequest || rec.Body.String() != g910BadPatch {
		t.Fatalf("quer 400 %q, veio %d %q", g910BadPatch, rec.Code, rec.Body.String())
	}
	if got := f.order(t, o.ID); got.Status != before.Status || got.Notes != before.Notes {
		t.Fatalf("o pedido mudou: %s %q", got.Status, got.Notes)
	}
	m := line.FindStringSubmatch(log)
	if m == nil {
		t.Fatalf("quer 1 linha só com os tamanhos, veio %q", log)
	}
	if m[1] != fmt.Sprint(256<<10+1) || m[2] != fmt.Sprint(len(raw)) {
		t.Fatalf("tamanhos: lidos %s (quer %d), Content-Length %s (quer %d)", m[1], 256<<10+1, m[2], len(raw))
	}
	if strings.Contains(log, "secreta") {
		t.Fatalf("o log leva o corpo: %q", log)
	}
}

func TestOrderPatchBrokenJSONHasNoGoText(t *testing.T) {
	for name, body := range map[string]string{
		"quebrado":    `{"notes": `,
		"lixo":        `não é json`,
		"tipo errado": `{"status": 3}`,
		"vazio":       ``,
	} {
		t.Run(name, func(t *testing.T) {
			f := checkoutServer(t)
			o := f.createOrder(t)
			if rec := f.patchRaw(t, o.ID, []byte(body)); rec.Code != http.StatusBadRequest || rec.Body.String() != g910BadPatch {
				t.Fatalf("quer 400 %q, veio %d %q", g910BadPatch, rec.Code, rec.Body.String())
			}
		})
	}
}

// Sem a senha de admin, o PATCH recusa antes de ler o corpo.
func TestOrderPatchNeedsAdminBeforeBody(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	rec := f.sendRaw(t, http.MethodPatch, "/api/orders/"+o.ID, []byte(`não é json`), nil)
	if rec.Code == http.StatusBadRequest || rec.Code == http.StatusOK {
		t.Fatalf("sem senha: %d %q", rec.Code, rec.Body.String())
	}
}
