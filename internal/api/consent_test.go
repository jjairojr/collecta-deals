package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"

	"opdeals/internal/consent"
)

func consentServer(t *testing.T) (*checkoutFixture, string) {
	t.Helper()
	f := checkoutServer(t)
	path := filepath.Join(t.TempDir(), "consents.json")
	f.s.Consents = consent.NewStore(path)
	f.s.PostSale.AgentToken = testAgentToken
	return f, path
}

func (f *checkoutFixture) consentSummary(t *testing.T) consentSummary {
	t.Helper()
	rec := f.do(t, http.MethodGet, "/api/consents/summary", nil, map[string]string{"X-Admin-Token": "admin"})
	var out consentSummary
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusOK {
		t.Fatalf("resumo: %d %s", rec.Code, rec.Body)
	}
	if strings.Contains(rec.Body.String(), "98888") || strings.Contains(rec.Body.String(), "telefone") {
		t.Fatalf("o resumo não pode listar ninguém: %s", rec.Body)
	}
	return out
}

// waitSummary espera a gravação feita por fora da resposta.
func (f *checkoutFixture) waitSummary(t *testing.T, ok func(consentSummary) bool) consentSummary {
	t.Helper()
	sum := f.consentSummary(t)
	for deadline := time.Now().Add(2 * time.Second); !ok(sum) && time.Now().Before(deadline); sum = f.consentSummary(t) {
		time.Sleep(5 * time.Millisecond)
	}
	return sum
}

func (f *checkoutFixture) optInLog() chan string {
	lines := make(chan string, 4)
	f.s.logOptIn = func(format string, args ...any) { lines <- fmt.Sprintf(format, args...) }
	return lines
}

func nextLine(t *testing.T, lines chan string) string {
	t.Helper()
	select {
	case l := <-lines:
		return l
	case <-time.After(2 * time.Second):
		t.Fatal("nada no log")
		return ""
	}
}

// Disco lento: o arquivo é um FIFO, e a leitura fica parada até alguém escrever. A
// compra responde do mesmo jeito, e o aceite entra quando o disco volta, com a hora do
// pedido e sem passar por cima de uma saída mais nova.
func TestSlowDiskDoesNotHoldThePurchase(t *testing.T) {
	f, path := consentServer(t)
	if err := syscall.Mkfifo(path, 0o600); err != nil {
		t.Skip(err)
	}
	old := optInSlow
	optInSlow = 50 * time.Millisecond
	t.Cleanup(func() { optInSlow = old })
	lines := f.optInLog()
	body := validOrderBody(1, 25000)
	body["marketingOptIn"], body["marketingText"] = true, "checkout-2"
	start := time.Now()
	rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "https://mp.test/") || time.Since(start) > time.Second {
		t.Fatalf("a compra esperou o aceite: %v %d %s", time.Since(start), rec.Code, rec.Body)
	}
	o := createdOrder(t, f, rec.Body.Bytes())
	if !o.MarketingOptIn || o.MarketingText != "checkout-2" {
		t.Fatalf("a escolha e o texto ficam no pedido: %+v %q", o.MarketingOptIn, o.MarketingText)
	}
	if got := nextLine(t, lines); !strings.Contains(got, "pedido #1 ainda não foi gravado") {
		t.Fatalf("a demora não fica em silêncio: %q", got)
	}
	if err := os.WriteFile(path, []byte("[]"), 0o600); err != nil { // o disco volta
		t.Fatal(err)
	}
	if sum := f.waitSummary(t, func(x consentSummary) bool { return x.Active == 1 }); sum.Active != 1 || sum.ByText["checkout-2"] != 1 {
		t.Fatalf("o aceite não se perde: %+v", sum)
	}
}

func TestOptInFailureIsInTheLogWithTheOrder(t *testing.T) {
	for name, setup := range map[string]func(*checkoutFixture, string, map[string]interface{}){
		"arquivo quebrado": func(_ *checkoutFixture, path string, _ map[string]interface{}) {
			_ = os.WriteFile(path, []byte("{"), 0o600)
		},
		"versão inventada": func(_ *checkoutFixture, _ string, b map[string]interface{}) { b["marketingText"] = "outra" },
	} {
		t.Run(name, func(t *testing.T) {
			f, path := consentServer(t)
			body := validOrderBody(1, 25000)
			body["marketingOptIn"], body["marketingText"] = true, "checkout-2"
			setup(f, path, body)
			lines := f.optInLog()
			if rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders()); rec.Code != http.StatusOK {
				t.Fatalf("a compra segue: %d %s", rec.Code, rec.Body)
			}
			log := nextLine(t, lines)
			if !strings.Contains(log, "aceite de novidades do pedido #1 não foi gravado") || strings.Contains(log, "98888") || strings.Contains(log, "@") {
				t.Fatalf("log com o pedido e sem dado de cliente: %q", log)
			}
		})
	}
}

func TestCheckoutOptIn(t *testing.T) {
	cases := map[string]struct {
		change func(map[string]interface{})
		text   string // versão gravada; vazio = não gravou
	}{
		"sem a caixa no pedido":      {func(map[string]interface{}) {}, ""},
		"caixa desmarcada":           {func(b map[string]interface{}) { b["marketingOptIn"] = false; b["marketingText"] = "checkout-2" }, ""},
		"caixa marcada":              {func(b map[string]interface{}) { b["marketingOptIn"] = true; b["marketingText"] = "checkout-2" }, "checkout-2"},
		"site aberto antes da troca": {func(b map[string]interface{}) { b["marketingOptIn"] = true }, "checkout-1"},
		"versão inventada":           {func(b map[string]interface{}) { b["marketingOptIn"] = true; b["marketingText"] = "outra" }, ""},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			f, path := consentServer(t)
			body := validOrderBody(1, 25000)
			c.change(body)
			if rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders()); rec.Code != http.StatusOK {
				t.Fatalf("a compra segue: %d %s", rec.Code, rec.Body)
			}
			want := 0
			if c.text != "" {
				want = 1
			}
			sum := f.waitSummary(t, func(x consentSummary) bool { return x.Active == want })
			if sum.Active != want || sum.ByText[c.text] != want {
				t.Fatalf("aceites = %+v, quero %d", sum, want)
			}
			raw, _ := os.ReadFile(path)
			for _, private := range []string{"@", "529", "Ana"} {
				if strings.Contains(string(raw), private) {
					t.Fatalf("só telefone e escolha no arquivo: %s", raw)
				}
			}
		})
	}
}

func TestOptInNeverBlocksTheOrder(t *testing.T) {
	f, path := consentServer(t)
	if err := os.WriteFile(path, []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	body := validOrderBody(1, 25000)
	body["marketingOptIn"], body["marketingText"] = true, "checkout-2"
	if rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders()); rec.Code != http.StatusOK {
		t.Fatalf("arquivo de aceite quebrado não pode parar a venda: %d %s", rec.Code, rec.Body)
	}
	f.s.Consents = nil
	body["buyer"] = map[string]string{"name": "Bia Lima", "email": "bia@example.com", "phone": "(11) 98888-7777", "cpf": "111.444.777-35"}
	if rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders()); rec.Code != http.StatusOK {
		t.Fatalf("sem o registro a venda segue: %d %s", rec.Code, rec.Body)
	}
}

func TestLeaveAndEarlierCount(t *testing.T) {
	f, _ := consentServer(t)
	body := validOrderBody(1, 25000)
	body["marketingOptIn"], body["marketingText"] = true, "inventada"
	if rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders()); rec.Code != http.StatusOK {
		t.Fatal(rec.Body)
	}
	if sum := f.waitSummary(t, func(x consentSummary) bool { return x.Earlier == 1 }); sum.Earlier != 1 || sum.Active != 0 {
		t.Fatalf("caixa marcada sem registro conta como anterior e fica fora: %+v", sum)
	}
	phone, _ := body["buyer"].(map[string]string)
	const agent = "/api/postsale/agent/consents/leave"
	for _, c := range []struct {
		path    string
		headers map[string]string
		phone   string
		want    int
	}{
		{agent, nil, phone["phone"], http.StatusUnauthorized},
		{"/api/consents/leave", nil, phone["phone"], http.StatusUnauthorized},
		{agent, agentAuth(), "ig:fulano", http.StatusBadRequest},
		{agent, agentAuth(), phone["phone"], http.StatusOK},
		{agent, agentAuth(), phone["phone"], http.StatusOK},
	} {
		if rec := f.do(t, http.MethodPost, c.path, map[string]string{"telefone": c.phone}, c.headers); rec.Code != c.want {
			t.Fatalf("%s = %d, quero %d: %s", c.path, rec.Code, c.want, rec.Body)
		}
	}
	if sum := f.consentSummary(t); sum.Left != 1 || sum.Earlier != 0 {
		t.Fatalf("saiu: %+v", sum)
	}
	if rec := f.do(t, http.MethodGet, "/api/consents/summary", nil, nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("resumo sem token = %d", rec.Code)
	}
}
