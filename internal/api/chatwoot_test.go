package api

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"opdeals/internal/chatwoot"
	"opdeals/internal/chatwootfake"
)

const cwSecret = "segredo-teste"

func (f *checkoutFixture) cw(t *testing.T, body, delivery, secret string, at time.Time) int {
	t.Helper()
	ts := strconv.FormatInt(at.Unix(), 10)
	m := hmac.New(sha256.New, []byte(secret))
	m.Write([]byte(ts + "." + body))
	req := httptest.NewRequest(http.MethodPost, "/api/whatsapp/chatwoot", bytes.NewBufferString(body))
	req.Header.Set("X-Chatwoot-Signature", "sha256="+hex.EncodeToString(m.Sum(nil)))
	req.Header.Set("X-Chatwoot-Timestamp", ts)
	req.Header.Set("X-Chatwoot-Delivery", delivery)
	rec := httptest.NewRecorder()
	f.s.Handler().ServeHTTP(rec, req)
	if strings.Contains(rec.Body.String(), "99999") {
		t.Fatalf("resposta com telefone: %s", rec.Body)
	}
	return rec.Code
}

func (f *checkoutFixture) cwWaiting(t *testing.T) chatwootWaiting {
	t.Helper()
	rec := f.do(t, http.MethodGet, "/api/postsale/agent/chatwoot", nil, agentAuth())
	var out chatwootWaiting
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusOK {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	if strings.Contains(rec.Body.String(), "77") {
		t.Fatalf("nem o número da conversa sai: %s", rec.Body)
	}
	return out
}

func TestChatwootWebhook(t *testing.T) {
	f := checkoutServer(t)
	now := recoveryClock
	f.s.postSale.now = func() time.Time { return now }
	f.s.PostSale.AgentToken = testAgentToken
	f.s.Chatwoot = chatwoot.NewInbox()
	const msg = `{"event":"message_created","message_type":"incoming","content":"meu zap é 62 99999-0001","sender":{"name":"Ana","phone_number":"+5562999990001"},"conversation":{"id":77}}`

	t.Setenv(chatwoot.EnvSecret, "")
	if got := f.cw(t, msg, "d0", cwSecret, now); got != http.StatusNotFound {
		t.Fatalf("desligado por padrão = %d", got)
	}
	if got := f.cw(t, msg, "d0", "", now); got != http.StatusNotFound {
		t.Fatalf("segredo vazio não abre a rota = %d", got)
	}
	if w := f.cwWaiting(t); w.On || w.Count != 0 || w.Channel != chatwoot.ChannelWeb {
		t.Fatalf("%+v", w)
	}

	t.Setenv(chatwoot.EnvSecret, cwSecret)
	for name, c := range map[string]struct {
		body, secret string
		at           time.Time
		want         int
	}{
		"outro segredo": {msg, "x", now, http.StatusUnauthorized},
		"velho":         {msg, cwSecret, now.Add(-10 * time.Minute), http.StatusRequestTimeout},
		"ilegível":      {`{"content":"62 99999-0001`, cwSecret, now, http.StatusBadRequest},
		"da loja":       {strings.Replace(msg, "incoming", "outgoing", 1), cwSecret, now, http.StatusOK},
		"grande demais": {`{"x":"` + strings.Repeat("a", chatwoot.MaxBody) + `"}`, cwSecret, now, http.StatusBadRequest},
	} {
		if got := f.cw(t, c.body, name, c.secret, c.at); got != c.want {
			t.Errorf("%s = %d, quero %d", name, got, c.want)
		}
	}
	now = now.Add(time.Minute)
	if w := f.cwWaiting(t); !w.On || w.Count != 0 {
		t.Fatalf("nada disso conta: %+v", w)
	}
	for range 3 {
		if got := f.cw(t, msg, "d1", cwSecret, now); got != http.StatusOK {
			t.Fatalf("= %d", got)
		}
	}
	start := now
	now = now.Add(time.Minute)
	if w := f.cwWaiting(t); w.Count != 1 || !w.OldestAt.Equal(start) || w.Channel != chatwoot.ChannelWeb {
		t.Fatalf("uma conversa, e quem responde segue o WhatsApp Web: %+v", w)
	}
	if rec := f.do(t, http.MethodGet, "/api/postsale/agent/chatwoot", nil, nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("sem token = %d", rec.Code)
	}
}

// cwOn liga o Chatwoot de mentira, com o token do Atendente.
func (f *checkoutFixture) cwOn(t *testing.T, now *time.Time) *chatwootfake.Server {
	t.Helper()
	fake := chatwootfake.New()
	t.Cleanup(fake.Close)
	f.s.postSale.now = func() time.Time { return *now }
	f.s.PostSale.AgentToken = testAgentToken
	f.s.Chatwoot = chatwoot.NewInbox()
	f.s.chatwootBase = fake.URL
	for _, n := range []string{chatwoot.EnvAccount, chatwoot.EnvInbox, chatwoot.EnvReadToken, chatwoot.EnvBotToken, chatwoot.EnvTestPhones} {
		t.Setenv(n, chatwootfake.Env(n))
	}
	fake.AddConversation(7, chatwootfake.Inbox, "pending", "+5562988887777", true, now.Unix())
	fake.AddConversation(8, chatwootfake.Inbox, "pending", "+5562999990001", true, now.Unix())
	return fake
}

func (f *checkoutFixture) cwDo(t *testing.T, method, path string, body any, out any) int {
	t.Helper()
	rec := f.do(t, method, "/api/postsale/agent/chatwoot"+path, body, agentAuth())
	got := rec.Body.String()
	for _, secret := range []string{chatwootfake.ReadToken, chatwootfake.BotToken, "token-de-pessoa", "99990001", "exemplo.test"} {
		if strings.Contains(got, secret) {
			t.Fatalf("%s vazou %s", path, secret)
		}
	}
	if out != nil {
		if err := json.Unmarshal(rec.Body.Bytes(), out); err != nil {
			t.Fatalf("%s: %s", path, got)
		}
	}
	return rec.Code
}

func TestChatwootReadAndNote(t *testing.T) {
	f, now := checkoutServer(t), recoveryClock
	fake := f.cwOn(t, &now)
	fake.AddMessage(7, 0, "velha", now.Add(-8*24*time.Hour).Unix())
	fake.AddMessage(7, 0, "oi", now.Add(-time.Hour).Unix())
	fake.AddMessage(7, 1, "oi, tudo bem?", now.Add(-50*time.Minute).Unix())
	fake.AddMessage(7, 2, "aviso", now.Add(-49*time.Minute).Unix())
	fake.AddRaw(7, map[string]any{"content": "sem tipo", "created_at": now.Add(-48 * time.Minute).Unix()})
	fake.AddRaw(7, map[string]any{"message_type": 0, "content": "", "created_at": now.Add(-47 * time.Minute).Unix(), "attachments": []any{map[string]any{"id": 1}}})

	var list chatwootList
	if code := f.cwDo(t, http.MethodGet, "/conversas", nil, &list); code != http.StatusOK || !list.On || len(list.Conversations) != 1 || list.Conversations[0].ID != 7 || !list.Conversations[0].Open {
		t.Fatalf("%d %+v", code, list)
	}
	if code := f.cwDo(t, http.MethodGet, "/conversas?situacao=resolved", nil, nil); code != http.StatusBadRequest {
		t.Fatal(code)
	}
	f.s.Chatwoot.Add("d", 7, now.Add(-time.Minute))
	var read chatwootRead
	if code := f.cwDo(t, http.MethodGet, "/conversas/7", nil, &read); code != http.StatusOK {
		t.Fatal(code)
	}
	var from []string
	for _, m := range read.Messages {
		from = append(from, m.From)
	}
	if got := strings.Join(from, ","); got != "cliente,loja,aviso do sistema,loja,cliente" || !read.Messages[4].File {
		t.Fatalf("%s %+v", got, read.Messages)
	}
	if n, _ := f.s.Chatwoot.Waiting(now.Add(time.Hour)); n != 0 {
		t.Fatal("lida sai da espera")
	}
	for path, want := range map[string]int{"/conversas/8": 404, "/conversas/99": 404, "/conversas/x": 404} {
		if code := f.cwDo(t, http.MethodGet, path, nil, nil); code != want {
			t.Errorf("%s = %d", path, code)
		}
		if code := f.cwDo(t, http.MethodPost, path+"/nota", map[string]string{"texto": "oi"}, nil); code != want {
			t.Errorf("nota %s = %d", path, code)
		}
	}
	if len(fake.Writes()) != 0 {
		t.Fatal("nada escrito")
	}
	if code := f.cwDo(t, http.MethodPost, "/conversas/7/nota", map[string]string{"texto": "ver preço"}, nil); code != http.StatusOK {
		t.Fatal(code)
	}
	if w := fake.Writes(); len(w) != 1 || w[0].Body["private"] != true {
		t.Fatalf("%+v", w)
	}
	for _, path := range []string{"/conversas", "/conversas/7"} {
		if rec := f.do(t, http.MethodGet, "/api/postsale/agent/chatwoot"+path, nil, nil); rec.Code != http.StatusUnauthorized {
			t.Errorf("%s sem token = %d", path, rec.Code)
		}
	}
	if rec := f.do(t, http.MethodPost, "/api/postsale/agent/chatwoot/conversas/7/nota", map[string]string{"texto": "x"}, nil); rec.Code != http.StatusUnauthorized {
		t.Errorf("nota sem token = %d", rec.Code)
	}
	fake.Status = http.StatusInternalServerError
	if code := f.cwDo(t, http.MethodGet, "/conversas", nil, nil); code != http.StatusBadGateway {
		t.Fatal(code)
	}

	t.Setenv(chatwoot.EnvReadToken, "")
	list = chatwootList{}
	if code := f.cwDo(t, http.MethodGet, "/conversas", nil, &list); code != http.StatusOK || list.On || len(list.Conversations) != 0 {
		t.Fatalf("desligado: %d %+v", code, list)
	}
	if code := f.cwDo(t, http.MethodGet, "/conversas/7", nil, nil); code != http.StatusNotFound {
		t.Fatal(code)
	}
}
