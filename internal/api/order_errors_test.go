package api

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"opdeals/internal/logx"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/trades"
)

// wantOrderError confere que o POST /api/orders respondeu em JSON, com o código
// esperado e sem o texto interno do erro (lote 122).
func wantOrderError(t *testing.T, rec *httptest.ResponseRecorder, status int, code string, secret string) {
	t.Helper()
	if rec.Code != status {
		t.Fatalf("status %d, quer %d, corpo %s", rec.Code, status, rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "application/json") {
		t.Fatalf("Content-Type %q, corpo %s", ct, rec.Body.String())
	}
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("corpo não é JSON: %v, %s", err, rec.Body.String())
	}
	if len(body) != 1 || body["error"] != code {
		t.Fatalf("corpo %v, quer só error=%s", body, code)
	}
	if secret != "" && strings.Contains(rec.Body.String(), secret) {
		t.Fatalf("corpo vaza o erro interno %q: %s", secret, rec.Body.String())
	}
}

func corruptFile(t *testing.T, name string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), name)
	if err := os.WriteFile(path, []byte("{quebrado"), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestOrderCreateCheckoutOffIsJSON(t *testing.T) {
	f := checkoutServer(t)
	f.s.Checkout.Gateway = nil
	rec := f.do(t, http.MethodPost, "/api/orders", validOrderBody(1, 25000), storefrontHeaders())
	wantOrderError(t, rec, http.StatusServiceUnavailable, "checkout_indisponivel", "desligado")
}

func TestOrderCreateStockReadErrorIsJSON(t *testing.T) {
	f := checkoutServer(t)
	f.s.games["onepiece"].Trades = trades.NewStore(corruptFile(t, "trades.json"), logx.New(io.Discard))
	rec := f.do(t, http.MethodPost, "/api/orders", validOrderBody(1, 25000), storefrontHeaders())
	wantOrderError(t, rec, http.StatusInternalServerError, "erro_interno", "invalid character")
}

func TestOrderCreateCancelPendingErrorIsJSON(t *testing.T) {
	f := checkoutServer(t)
	f.s.Checkout.Orders = orders.NewStore(corruptFile(t, "orders.json"), logx.New(io.Discard))
	rec := f.do(t, http.MethodPost, "/api/orders", validOrderBody(1, 25000), storefrontHeaders())
	wantOrderError(t, rec, http.StatusInternalServerError, "erro_interno", "invalid character")
}

// Falha ao gravar a preferência, depois de criar o pedido e reservar o cupom: o
// comprador não recebe o link, então o pedido é cancelado e solta estoque e cupom.
func TestOrderCreateAttachFailureCancelsAndReleases(t *testing.T) {
	f, fc := couponServer(t)
	orig := attachPreference
	t.Cleanup(func() { attachPreference = orig })
	const secret = "disco cheio em /data/orders.json"
	attachPreference = func(*orders.Store, string, mercadopago.Preference) (orders.Order, error) {
		return orders.Order{}, errors.New(secret)
	}

	rec := f.do(t, http.MethodPost, "/api/orders", couponBody(2, 25000, "c1"), storefrontHeaders())
	wantOrderError(t, rec, http.StatusInternalServerError, "erro_interno", secret)

	all, err := f.s.Checkout.Orders.List()
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 1 {
		t.Fatalf("pedidos = %d", len(all))
	}
	got := all[0]
	if got.Status != orders.StatusCancelled || !strings.Contains(got.Notes, "falha ao gravar a preferência MP") || strings.Contains(got.Notes, secret) {
		t.Fatalf("pedido status=%s notas=%q", got.Status, got.Notes)
	}
	if got.CouponsReleasedAt.IsZero() {
		t.Fatal("cupom não foi solto")
	}
	if codes := fc.releasedCodes(); len(codes) != 1 || codes[0] != "IND-C1" {
		t.Fatalf("cupons soltos = %v", codes)
	}

	// Estoque solto: outra pessoa compra as mesmas 2 unidades de R$ 250.
	attachPreference = orig
	other := validOrderBody(2, 25000)
	other["buyer"] = map[string]string{"name": "Bia Lima", "email": "bia@example.com", "phone": "(11) 98888-7777", "cpf": "111.444.777-35"}
	if rec := f.do(t, http.MethodPost, "/api/orders", other, storefrontHeaders()); rec.Code != http.StatusOK {
		t.Fatalf("estoque continuou preso: status %d corpo %s", rec.Code, rec.Body.String())
	}
}

// O caminho feliz continua devolvendo o link e gravando a preferência.
func TestOrderCreateStillAttachesPreference(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	if o.Status != orders.StatusPending || o.MP.PreferenceID != "pref-"+o.ID || o.MP.InitPoint != "https://mp.test/"+o.ID {
		t.Fatalf("pedido = %+v", o.MP)
	}
}
