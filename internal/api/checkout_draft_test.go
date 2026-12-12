package api

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"opdeals/internal/logx"
)

// Dados de mentira, no formato que o site manda (lote 159).
func sampleDraft() map[string]any {
	return map[string]any{
		"v":     1,
		"lines": []map[string]any{{"sku": teachSKU, "qty": 1}},
		"buyer": map[string]string{"name": "Ana Souza", "email": "ana@example.com", "phone": "(11) 99999-8888", "cpf": "529.982.247-25"},
		"mode":  "ship",
		"address": map[string]string{
			"cep": "04538-132", "street": "Av. Faria Lima", "number": "1000", "district": "Itaim", "city": "São Paulo", "state": "SP", "recipient": "Ana Souza",
		},
		"serviceID": 17,
		"joinOrder": false,
	}
}

func draftHeaders(ip string) map[string]string {
	h := storefrontHeaders()
	h[draftBuyerIP] = ip
	return h
}

func (f *checkoutFixture) saveDraft(t *testing.T, ip string, draft any) (*httptest.ResponseRecorder, string) {
	t.Helper()
	rec := f.do(t, http.MethodPost, "/api/checkout-draft", map[string]any{"draft": draft}, draftHeaders(ip))
	var out struct {
		Code string `json:"code"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return rec, out.Code
}

func (f *checkoutFixture) redeemDraft(t *testing.T, ip, code string) *httptest.ResponseRecorder {
	t.Helper()
	return f.do(t, http.MethodPost, "/api/checkout-draft/redeem", map[string]any{"code": code}, draftHeaders(ip))
}

// relógio de teste que só anda quando mandado.
type fakeClock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *fakeClock) now() time.Time { c.mu.Lock(); defer c.mu.Unlock(); return c.t }
func (c *fakeClock) add(d time.Duration) {
	c.mu.Lock()
	c.t = c.t.Add(d)
	c.mu.Unlock()
}

func withClock(f *checkoutFixture) *fakeClock {
	c := &fakeClock{t: time.Date(2026, 12, 12, 21, 0, 0, 0, time.UTC)}
	f.s.drafts.now = c.now
	return c
}

func TestDraftSaveAndRedeemOnce(t *testing.T) {
	f := checkoutServer(t)
	rec, code := f.saveDraft(t, "203.0.113.7", sampleDraft())
	if rec.Code != http.StatusCreated {
		t.Fatalf("gravar: %d %s", rec.Code, rec.Body)
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("Cache-Control = %q", rec.Header().Get("Cache-Control"))
	}
	var created struct {
		Code         string `json:"code"`
		ExpiresInSec int    `json:"expiresInSec"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	if created.ExpiresInSec != 1800 {
		t.Fatalf("expiresInSec = %d, quer 1800", created.ExpiresInSec)
	}
	// 256 bits aleatórios em base64url, sem nada do comprador.
	raw, err := base64.RawURLEncoding.DecodeString(code)
	if err != nil || len(raw) != 32 || len(code) != 43 {
		t.Fatalf("código %q: %d bytes, err %v", code, len(raw), err)
	}

	rec = f.redeemDraft(t, "198.51.100.9", code)
	if rec.Code != http.StatusOK {
		t.Fatalf("trocar: %d %s", rec.Code, rec.Body)
	}
	var got struct {
		Draft map[string]any `json:"draft"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	want, _ := json.Marshal(sampleDraft())
	have, _ := json.Marshal(got.Draft)
	if !bytes.Equal(want, have) {
		t.Fatalf("rascunho mudou:\n%s\n%s", have, want)
	}

	// Uso único: a segunda troca não acha nada.
	rec = f.redeemDraft(t, "198.51.100.9", code)
	if rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), "nao_encontrado") {
		t.Fatalf("segunda troca: %d %s", rec.Code, rec.Body)
	}
	if len(f.s.drafts.items) != 0 {
		t.Fatalf("ficaram %d rascunhos na memória", len(f.s.drafts.items))
	}
}

func TestDraftCodesAreDistinct(t *testing.T) {
	f := checkoutServer(t)
	seen := map[string]bool{}
	for i := 0; i < 50; i++ {
		_, code := f.saveDraft(t, fmt.Sprintf("10.0.%d.1", i), sampleDraft())
		if code == "" || seen[code] {
			t.Fatalf("código vazio ou repetido na volta %d", i)
		}
		seen[code] = true
	}
}

func TestDraftExpiresAfter30Minutes(t *testing.T) {
	f := checkoutServer(t)
	clock := withClock(f)
	_, early := f.saveDraft(t, "203.0.113.7", sampleDraft())
	_, late := f.saveDraft(t, "203.0.113.7", sampleDraft())

	clock.add(draftTTL - time.Second)
	if rec := f.redeemDraft(t, "198.51.100.9", early); rec.Code != http.StatusOK {
		t.Fatalf("a 29:59 ainda vale: %d", rec.Code)
	}
	clock.add(time.Second)
	if rec := f.redeemDraft(t, "198.51.100.9", late); rec.Code != http.StatusNotFound {
		t.Fatalf("a 30:00 venceu: %d %s", rec.Code, rec.Body)
	}
	// O vencido sai da memória mesmo sem troca.
	f.saveDraft(t, "203.0.113.8", sampleDraft())
	clock.add(draftTTL)
	f.saveDraft(t, "203.0.113.8", sampleDraft())
	if n := len(f.s.drafts.items); n != 1 {
		t.Fatalf("vivos = %d, quer 1", n)
	}
}

// Vencido, usado e inválido respondem igual, para não dizer qual dos três.
func TestDraftBadCodesAllLookTheSame(t *testing.T) {
	f := checkoutServer(t)
	clock := withClock(f)
	_, used := f.saveDraft(t, "203.0.113.7", sampleDraft())
	f.redeemDraft(t, "198.51.100.9", used)
	_, expired := f.saveDraft(t, "203.0.113.7", sampleDraft())
	clock.add(draftTTL)
	unknown := base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32))

	var first string
	for _, code := range []string{used, expired, unknown, "", "curto", strings.Repeat("!", 43), used + "A"} {
		rec := f.redeemDraft(t, "198.51.100.9", code)
		if rec.Code != http.StatusNotFound {
			t.Fatalf("código %q: %d", code, rec.Code)
		}
		if first == "" {
			first = rec.Body.String()
		}
		if rec.Body.String() != first {
			t.Fatalf("resposta diferente para %q: %s x %s", code, rec.Body, first)
		}
	}
	// Corpo que nem é JSON também é só "não achei".
	req := httptest.NewRequest(http.MethodPost, "/api/checkout-draft/redeem", strings.NewReader("nada"))
	for k, v := range draftHeaders("198.51.100.9") {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	f.s.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound || rec.Body.String() != first {
		t.Fatalf("corpo inválido: %d %s", rec.Code, rec.Body)
	}
}

func TestDraftNeedsStorefrontToken(t *testing.T) {
	f := checkoutServer(t)
	for _, path := range []string{"/api/checkout-draft", "/api/checkout-draft/redeem"} {
		rec := f.do(t, http.MethodPost, path, map[string]any{"draft": sampleDraft()}, nil)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("%s sem token: %d", path, rec.Code)
		}
		rec = f.do(t, http.MethodPost, path, map[string]any{"draft": sampleDraft()}, map[string]string{"X-Storefront-Token": "errado"})
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("%s com token errado: %d", path, rec.Code)
		}
	}
	if len(f.s.drafts.items) != 0 {
		t.Fatal("gravou sem token")
	}
}

func TestDraftRejectsBadOrHugeBodies(t *testing.T) {
	f := checkoutServer(t)
	for _, draft := range []any{nil, "texto", 12, []any{1, 2}} {
		if rec, _ := f.saveDraft(t, "203.0.113.7", draft); rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "rascunho_invalido") {
			t.Fatalf("rascunho %v: %d %s", draft, rec.Code, rec.Body)
		}
	}
	huge := map[string]any{"pad": strings.Repeat("x", draftMaxBytes)}
	if rec, _ := f.saveDraft(t, "203.0.113.8", huge); rec.Code != http.StatusRequestEntityTooLarge || !strings.Contains(rec.Body.String(), "rascunho_grande") {
		t.Fatalf("rascunho grande: %d %s", rec.Code, rec.Body)
	}
	if len(f.s.drafts.items) != 0 {
		t.Fatal("gravou rascunho recusado")
	}
}

func TestDraftLimitsPerIP(t *testing.T) {
	f := checkoutServer(t)
	clock := withClock(f)
	for i := 0; i < draftSavesPerIP; i++ {
		if rec, _ := f.saveDraft(t, "203.0.113.7", sampleDraft()); rec.Code != http.StatusCreated {
			t.Fatalf("gravação %d: %d", i+1, rec.Code)
		}
	}
	rec, _ := f.saveDraft(t, "203.0.113.7", sampleDraft())
	if rec.Code != http.StatusTooManyRequests || !strings.Contains(rec.Body.String(), "muitos_rascunhos") {
		t.Fatalf("11ª gravação: %d %s", rec.Code, rec.Body)
	}
	// Outro IP segue livre; o mesmo volta depois da janela.
	if rec, _ := f.saveDraft(t, "203.0.113.99", sampleDraft()); rec.Code != http.StatusCreated {
		t.Fatalf("outro IP: %d", rec.Code)
	}
	clock.add(draftWindow)
	if rec, _ := f.saveDraft(t, "203.0.113.7", sampleDraft()); rec.Code != http.StatusCreated {
		t.Fatalf("depois da janela: %d", rec.Code)
	}

	for i := 0; i < draftRedeemsPerIP; i++ {
		f.redeemDraft(t, "198.51.100.9", "x")
	}
	rec = f.redeemDraft(t, "198.51.100.9", "x")
	if rec.Code != http.StatusTooManyRequests || !strings.Contains(rec.Body.String(), "muitas_tentativas") {
		t.Fatalf("21ª troca: %d %s", rec.Code, rec.Body)
	}
}

func TestDraftIPFallsBackToCaller(t *testing.T) {
	r := httptest.NewRequest(http.MethodPost, "/", nil)
	r.RemoteAddr = "192.0.2.4:5555"
	if got := draftIP(r); got != "192.0.2.4" {
		t.Fatalf("sem cabeçalho: %q", got)
	}
	r.Header.Set(draftBuyerIP, "não é ip")
	if got := draftIP(r); got != "192.0.2.4" {
		t.Fatalf("cabeçalho inválido: %q", got)
	}
	r.Header.Set(draftBuyerIP, " 2001:db8::1 ")
	if got := draftIP(r); got != "2001:db8::1" {
		t.Fatalf("IPv6: %q", got)
	}
}

func TestDraftLiveCap(t *testing.T) {
	f := checkoutServer(t)
	clock := withClock(f)
	for i := 0; i < draftMaxLive; i++ {
		if rec, _ := f.saveDraft(t, fmt.Sprintf("10.%d.%d.1", i/250, i%250), sampleDraft()); rec.Code != http.StatusCreated {
			t.Fatalf("gravação %d: %d", i+1, rec.Code)
		}
	}
	rec, _ := f.saveDraft(t, "203.0.113.7", sampleDraft())
	if rec.Code != http.StatusServiceUnavailable || !strings.Contains(rec.Body.String(), "rascunhos_cheios") {
		t.Fatalf("acima do teto: %d %s", rec.Code, rec.Body)
	}
	clock.add(draftTTL)
	if rec, _ := f.saveDraft(t, "203.0.113.7", sampleDraft()); rec.Code != http.StatusCreated {
		t.Fatalf("depois de vencer: %d", rec.Code)
	}
}

// Nada do comprador nem o código vão para o log, nem para o arquivo do guarda de gravações.
func TestDraftNeverLogged(t *testing.T) {
	f := checkoutServer(t)
	var logs bytes.Buffer
	f.s.Checkout.Log = logx.New(&logs)
	prev := log.Writer()
	log.SetOutput(&logs)
	defer log.SetOutput(prev)
	f.s.WritesPath = filepath.Join(t.TempDir(), "writes.json")

	// Com a senha do painel e um código de gravação, o guarda guardaria a resposta.
	h := draftHeaders("203.0.113.7")
	h["X-Admin-Token"] = "admin"
	h[writeCodeHeader] = "0f8fad5b-d9cb-469f-a165-70867728950e"
	rec := f.do(t, http.MethodPost, "/api/checkout-draft", map[string]any{"draft": sampleDraft()}, h)
	var out struct {
		Code string `json:"code"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	if rec.Code != http.StatusCreated || out.Code == "" {
		t.Fatalf("gravar: %d %s", rec.Code, rec.Body)
	}
	h[writeCodeHeader] = "1f8fad5b-d9cb-469f-a165-70867728950e"
	if rec := f.do(t, http.MethodPost, "/api/checkout-draft/redeem", map[string]any{"code": out.Code}, h); rec.Code != http.StatusOK {
		t.Fatalf("trocar: %d", rec.Code)
	}
	f.redeemDraft(t, "198.51.100.9", out.Code) // 404
	f.saveDraft(t, "203.0.113.7", map[string]any{"pad": strings.Repeat("x", draftMaxBytes)})

	saved, _ := os.ReadFile(f.s.WritesPath)
	for _, secret := range []string{out.Code, "Ana Souza", "ana@example.com", "99999-8888", "529.982.247-25", "04538-132", "Faria Lima"} {
		if strings.Contains(logs.String(), secret) {
			t.Fatalf("log tem %q:\n%s", secret, logs.String())
		}
		if bytes.Contains(saved, []byte(secret)) {
			t.Fatalf("arquivo do guarda tem %q", secret)
		}
	}
	for _, path := range []string{"/api/checkout-draft", "/api/checkout-draft/redeem"} {
		if guardedWrite(httptest.NewRequest(http.MethodPost, path, nil)) {
			t.Fatalf("%s passa pelo guarda de gravações", path)
		}
	}
}

// Muitas gravações e trocas ao mesmo tempo (rode com -race).
func TestDraftConcurrent(t *testing.T) {
	f := checkoutServer(t)
	var wg sync.WaitGroup
	for i := 0; i < 40; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			ip := fmt.Sprintf("10.1.%d.1", i)
			rec, code := f.saveDraft(t, ip, sampleDraft())
			if rec.Code != http.StatusCreated {
				t.Errorf("gravar %d: %d", i, rec.Code)
				return
			}
			if rec := f.redeemDraft(t, ip, code); rec.Code != http.StatusOK {
				t.Errorf("trocar %d: %d", i, rec.Code)
			}
		}(i)
	}
	wg.Wait()
	if n := len(f.s.drafts.items); n != 0 {
		t.Fatalf("sobraram %d", n)
	}
}
