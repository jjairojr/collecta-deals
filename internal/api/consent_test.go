package api

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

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
			sum := f.consentSummary(t)
			want := 0
			if c.text != "" {
				want = 1
			}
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
	if sum := f.consentSummary(t); sum.Earlier != 1 || sum.Active != 0 {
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

func TestChatOptInIsOffAndNeedsAClearYes(t *testing.T) {
	f, _ := consentServer(t)
	const path = "/api/postsale/agent/consents/accept"
	post := func(answer string, headers map[string]string) int {
		return f.do(t, http.MethodPost, path, map[string]string{"telefone": "62 99999-0001", "resposta": answer}, headers).Code
	}
	if got := post("sim", agentAuth()); got != http.StatusForbidden {
		t.Fatalf("desligado por padrão: %d", got)
	}
	t.Setenv(envChatOptIn, "1")
	for answer, want := range map[string]int{"depois vejo": http.StatusConflict, "": http.StatusConflict, "ok": http.StatusConflict} {
		if got := post(answer, agentAuth()); got != want {
			t.Fatalf("%q = %d", answer, got)
		}
	}
	if got := post("sim", nil); got != http.StatusUnauthorized {
		t.Fatalf("sem token = %d", got)
	}
	if sum := f.consentSummary(t); sum.Active != 0 {
		t.Fatalf("nada gravado até aqui: %+v", sum)
	}
	if got := post("Sim, quero", agentAuth()); got != http.StatusOK {
		t.Fatalf("sim claro = %d", got)
	}
	if sum := f.consentSummary(t); sum.Active != 1 || sum.ByText["conversa-1"] != 1 {
		t.Fatalf("%+v", sum)
	}
}
