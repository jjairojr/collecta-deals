package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// rawPost manda o corpo como veio, sem passar pelo JSON do teste (G1116).
func rawPost(t *testing.T, f *checkoutFixture, path string, body []byte) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, path, bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	for k, v := range storefrontHeaders() {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	f.s.Handler().ServeHTTP(rec, req)
	return rec
}

func wantOrderInvalid(t *testing.T, rec *httptest.ResponseRecorder) {
	t.Helper()
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, corpo %s", rec.Code, rec.Body.String())
	}
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("corpo não é JSON: %q", rec.Body.String())
	}
	if len(out) != 1 || out["error"] != "pedido inválido" {
		t.Fatalf("corpo = %s", rec.Body.String())
	}
	for _, cru := range []string{"json:", "Go struct", "orderLineInput", "unmarshal", "invalid character", "EOF", "too large"} {
		if strings.Contains(rec.Body.String(), cru) {
			t.Fatalf("erro do Go vazou (%q): %s", cru, rec.Body.String())
		}
	}
}

func wantNoOrders(t *testing.T, f *checkoutFixture) {
	t.Helper()
	if all, _ := f.s.Checkout.Orders.List(); len(all) != 0 {
		t.Fatalf("nada deveria ser gravado: %d pedidos", len(all))
	}
}

func TestOrderCreateBadBodyHidesGoError(t *testing.T) {
	for name, body := range map[string]string{
		"qty em texto":     `{"lines":[{"sku":"x","qty":"1"}]}`,
		"não é JSON":       `pedido`,
		"cortado":          `{"lines":[{"sku":`,
		"vazio":            ``,
		"comprador número": `{"buyer":5}`,
	} {
		t.Run(name, func(t *testing.T) {
			f := checkoutServer(t)
			wantOrderInvalid(t, rawPost(t, f, "/api/orders", []byte(body)))
			wantNoOrders(t, f)
		})
	}
}

// padded põe espaços na frente do JSON até o corpo ter size bytes. Espaço no começo
// obriga a leitura a passar por tudo; no fim, o decodificador pararia antes.
func padded(t *testing.T, body map[string]interface{}, size int) []byte {
	t.Helper()
	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	if len(raw) > size {
		t.Fatalf("corpo base %d > %d", len(raw), size)
	}
	return append(bytes.Repeat([]byte(" "), size-len(raw)), raw...)
}

func TestOrderCreateBodyLimit(t *testing.T) {
	f := checkoutServer(t)
	var rec *httptest.ResponseRecorder
	log := logOf(t, func() {
		rec = rawPost(t, f, "/api/orders", padded(t, validOrderBody(1, 25000), orderBodyMax))
	})
	if rec.Code == http.StatusBadRequest || strings.Contains(rec.Body.String(), "pedido inválido") {
		t.Fatalf("no limite exato o pedido passa: %d %s", rec.Code, rec.Body.String())
	}
	if all, _ := f.s.Checkout.Orders.List(); len(all) != 1 {
		t.Fatalf("no limite exato: %d pedidos, quer 1", len(all))
	}
	if strings.Contains(log, "corpo acima") {
		t.Fatalf("log de corpo grande no limite exato: %q", log)
	}

	big := checkoutServer(t)
	log = logOf(t, func() {
		rec = rawPost(t, big, "/api/orders", padded(t, validOrderBody(1, 25000), orderBodyMax+1))
	})
	wantOrderInvalid(t, rec)
	wantNoOrders(t, big)
	lines := strings.Count(log, "pedido recusado: corpo acima")
	if lines != 1 || !strings.Contains(log, fmt.Sprintf("corpo acima de %d bytes", orderBodyMax)) {
		t.Fatalf("quer 1 linha de log do corpo grande, veio %q", log)
	}
	checkNoPrivateLog(t, log)
}

// Um carrinho de 1.000 itens com SKU longo cabe no limite (o comentário de orderBodyMax).
func TestOrderBodyLimitFitsBigCart(t *testing.T) {
	body := validOrderBody(1, 25000)
	lines := make([]map[string]interface{}, 1000)
	for i := range lines {
		lines[i] = map[string]interface{}{"sku": fmt.Sprintf("single|pokemon|charizard-ex|sv03-%03d|jp|", i), "qty": 1, "unitCents": 125000}
	}
	body["lines"] = lines
	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	if len(raw) >= orderBodyMax {
		t.Fatalf("carrinho de 1.000 itens tem %d bytes, limite %d", len(raw), orderBodyMax)
	}
	t.Logf("carrinho de 1.000 itens: %d bytes", len(raw))
	f := checkoutServer(t)
	rec := rawPost(t, f, "/api/orders", raw)
	if strings.Contains(rec.Body.String(), "pedido inválido") {
		t.Fatalf("carrinho grande caiu no corpo inválido: %d %s", rec.Code, rec.Body.String())
	}
}

func checkNoPrivateLog(t *testing.T, log string) {
	t.Helper()
	for _, p := range []string{"Ana Souza", "ana@example.com", "529.982.247-25", "99999-8888", "Faria Lima"} {
		if strings.Contains(log, p) {
			t.Fatalf("dado pessoal no log: %q", log)
		}
	}
}

func TestCouponsOffConflictCode(t *testing.T) {
	f := checkoutServer(t)
	rec := f.do(t, http.MethodPost, "/api/orders", couponBody(1, 25000, "c1"), storefrontHeaders())
	if rec.Code != http.StatusConflict {
		t.Fatalf("status = %d %s", rec.Code, rec.Body.String())
	}
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	if len(out) != 1 || out["error"] != "cupons_desligados" {
		t.Fatalf("corpo = %s", rec.Body.String())
	}
	if strings.Contains(rec.Body.String(), "coupon_invalid") || strings.Contains(rec.Body.String(), "indispon") {
		t.Fatalf("texto antigo no 409: %s", rec.Body.String())
	}
	wantNoOrders(t, f)
}

// Os outros 409 de cupom seguem coupon_invalid (G1116 só troca o de cupons desligados).
func TestOtherCouponConflictsUnchanged(t *testing.T) {
	f := checkoutServer(t)
	body := couponBody(1, 25000, "c1")
	body["promoCode"] = "NATAL"
	rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), `"coupon_invalid"`) || !strings.Contains(rec.Body.String(), promoNoStacking) {
		t.Fatalf("cupom + promo: %d %s", rec.Code, rec.Body.String())
	}
}

func TestCardUnknownOrderJSON(t *testing.T) {
	f, gw := cardServer(t, true, "APP_USR-pub")
	rec := f.do(t, http.MethodPost, "/api/orders/0000000000000000/card", payBody(1), storefrontHeaders())
	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d %s", rec.Code, rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "application/json") {
		t.Fatalf("Content-Type = %q", ct)
	}
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("corpo não é JSON: %q", rec.Body.String())
	}
	if out["error"] != "pedido_nao_encontrado" || out["mayHaveCharged"] != false || len(out) != 2 {
		t.Fatalf("corpo = %s", rec.Body.String())
	}
	if len(gw.inputs) != 0 {
		t.Fatalf("nada vai ao Mercado Pago: %d chamadas", len(gw.inputs))
	}

	off, gwOff := cardServer(t, false, "APP_USR-pub")
	rec = off.do(t, http.MethodPost, "/api/orders/0000000000000000/card", payBody(1), storefrontHeaders())
	if rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), "cartao_no_site_desligado") || len(gwOff.inputs) != 0 {
		t.Fatalf("cartão desligado muda: %d %s", rec.Code, rec.Body.String())
	}
}
