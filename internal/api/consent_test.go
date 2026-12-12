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
	"opdeals/internal/orders"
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
			withoutTime := consentFileWithoutTime(t, raw)
			for _, private := range []string{"@", "529", "Ana"} {
				if strings.Contains(withoutTime, private) {
					t.Fatalf("só telefone e escolha no arquivo: %s", raw)
				}
			}
		})
	}
}

// consentFileWithoutTime devolve o arquivo de aceites sem a hora ("em") de cada
// escolha. A hora tem microssegundos e pode conter "529", o começo do CPF do
// teste; os outros campos não podem ter dado do comprador (lote 127).
func consentFileWithoutTime(t *testing.T, raw []byte) string {
	t.Helper()
	if len(raw) == 0 {
		return ""
	}
	var contacts []map[string]any
	if err := json.Unmarshal(raw, &contacts); err != nil {
		t.Fatalf("arquivo de aceites ilegível: %v, %s", err, raw)
	}
	for _, c := range contacts {
		events, _ := c["historico"].([]any)
		for _, e := range events {
			ev, ok := e.(map[string]any)
			if !ok {
				t.Fatalf("escolha fora do formato: %v", e)
			}
			if _, ok := ev["em"].(string); !ok {
				t.Fatalf("escolha sem hora: %v", ev)
			}
			delete(ev, "em")
		}
	}
	out, err := json.Marshal(contacts)
	if err != nil {
		t.Fatal(err)
	}
	return string(out)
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

func TestConsentImportRoute(t *testing.T) {
	f, path := consentServer(t)
	admin := map[string]string{"X-Admin-Token": "admin"}
	seed := func(phone, text string, optIn bool, at time.Time) {
		o := recoveryOrderAt("", at.Add(orders.ReservationTTL), orders.StatusPending, phone)
		o.MarketingOptIn, o.MarketingText = optIn, text
		f.seed(t, o)
	}
	before, after := oldBoxUntil.Add(-24*time.Hour), oldBoxUntil.Add(time.Hour)
	seed("62 99999-0001", "", true, before)
	seed("62 99999-0002", "", false, before) // comprou sem marcar
	seed("62 99999-0003", "", true, after)   // depois da troca, sem versão: não se sabe o texto
	seed("62 99999-0004", "checkout-2", true, after)

	for _, c := range []struct {
		headers map[string]string
		body    any
		want    int
	}{{nil, map[string]bool{"aplicar": true}, 401}, {agentAuth(), map[string]bool{"aplicar": true}, 401}, {admin, "x", 400}} {
		if rec := f.do(t, http.MethodPost, "/api/consents/import", c.body, c.headers); rec.Code != c.want {
			t.Fatalf("%v = %d, quero %d", c.body, rec.Code, c.want)
		}
	}
	run := func(apply bool) consent.ImportResult {
		rec := f.do(t, http.MethodPost, "/api/consents/import", map[string]bool{"aplicar": apply}, admin)
		var out consent.ImportResult
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusOK || strings.Contains(rec.Body.String(), "99999") {
			t.Fatalf("só números: %d %s", rec.Code, rec.Body)
		}
		return out
	}
	want := consent.ImportResult{Orders: 3, Added: 2, NoText: 1, After: 2}
	if got := run(false); got != want {
		t.Fatalf("prévia %+v", got)
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("a prévia não grava")
	}
	if got := run(true); got != want {
		t.Fatalf("aplicada %+v", got)
	}
	if got := run(true); got.Added != 0 || got.Already != 2 || got.Before != 2 || got.After != 2 {
		t.Fatalf("de novo %+v", got)
	}
	if sum := f.consentSummary(t); sum.Active != 2 || sum.ByText["checkout-1"] != 1 || sum.ByText["checkout-2"] != 1 {
		t.Fatalf("%+v", sum)
	}
}
