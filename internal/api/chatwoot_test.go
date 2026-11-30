package api

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"opdeals/internal/chatwoot"
	"opdeals/internal/chatwootfake"
	"opdeals/internal/conversations"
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

func TestChatwootReplyHumanAndChannel(t *testing.T) {
	f, now := checkoutServer(t), recoveryClock
	fake := f.cwOn(t, &now)
	last := fake.AddMessage(7, 0, "oi", now.Add(-time.Minute).Unix())
	body := map[string]any{"texto": "oi, tudo bem?", "ultima_mensagem": last}
	var out chatwoot.Outcome
	if code := f.cwDo(t, http.MethodPost, "/conversas/7/resposta", body, nil); code != http.StatusNotFound {
		t.Fatal("sem registro não responde:", code)
	}
	f.s.ChatwootSent = chatwoot.NewLedger(filepath.Join(t.TempDir(), "e.json"))
	f.s.PostSale.Conversations = conversations.NewStore(filepath.Join(t.TempDir(), "c.json"))
	for _, env := range [][2]string{{"", ""}, {"", "teste"}, {"web", "teste"}, {"teste", ""}, {"teste", "ao_vivo"}, {"outro", "teste"}} {
		t.Setenv(chatwoot.EnvChannel, env[0])
		t.Setenv(chatwoot.EnvMode, env[1])
		if code := f.cwDo(t, http.MethodPost, "/conversas/7/resposta", body, &out); code != http.StatusOK || out.Sent || out.Reason == "" {
			t.Errorf("%v: %d %+v", env, code, out)
		}
	}
	if len(fake.Writes()) != 0 {
		t.Fatal("nada saiu")
	}
	t.Setenv(chatwoot.EnvChannel, "teste")
	t.Setenv(chatwoot.EnvMode, "teste")
	for _, p := range []string{"/resposta", "/humano"} {
		if code := f.cwDo(t, http.MethodPost, "/conversas/8"+p, body, nil); code != http.StatusNotFound {
			t.Errorf("8%s = %d", p, code)
		}
		if rec := f.do(t, http.MethodPost, "/api/postsale/agent/chatwoot/conversas/7"+p, body, nil); rec.Code != http.StatusUnauthorized {
			t.Errorf("%s sem token = %d", p, rec.Code)
		}
	}

	conv, _, err := f.s.PostSale.Conversations.Create(func([]conversations.Conversation) (conversations.Conversation, bool) {
		return conversations.Conversation{Phone: "(62) 98888-7777", State: conversations.StateWait, WindowEndsAt: now.Add(time.Hour)}, true
	})
	if err != nil {
		t.Fatal(err)
	}
	if f.cwDo(t, http.MethodPost, "/conversas/7/resposta", body, &out); out.Sent || !strings.Contains(out.Reason, "pós-venda") {
		t.Fatalf("%+v", out)
	}
	for state, want := range map[conversations.State]bool{conversations.StateQueued: true, conversations.StateActive: true, conversations.StateHuman: true,
		conversations.StateWait: true, conversations.StateClosed: false, conversations.StateCompose: false} {
		if _, err := f.s.PostSale.Conversations.Transact(conv.ID, func(c *conversations.Conversation) error { c.State = state; return nil }); err != nil {
			t.Fatal(err)
		}
		if got, err := f.s.postSaleHas("6288887777", now); err != nil || got != want {
			t.Errorf("%s = %v %v", state, got, err)
		}
		if got, _ := f.s.postSaleHas("6288887777", now.Add(2*time.Hour)); got {
			t.Errorf("%s depois da janela", state)
		}
		if got, _ := f.s.postSaleHas("6288880000", now); got {
			t.Errorf("%s outro telefone", state)
		}
	}
	_, _ = f.s.PostSale.Conversations.Transact(conv.ID, func(c *conversations.Conversation) error { c.State = conversations.StateClosed; return nil })
	if f.cwDo(t, http.MethodPost, "/conversas/7/resposta", body, &out); !out.Sent || len(fake.Writes()) != 1 {
		t.Fatalf("%+v", out)
	}
	if code := f.cwDo(t, http.MethodPost, "/conversas/7/humano", nil, nil); code != http.StatusOK || len(fake.Writes()) != 2 {
		t.Fatal(code)
	}

	for _, c := range [][3]string{{"", "62 98888-7777", "web"}, {"teste", "+55 62 98888-7777", "chatwoot"}, {"teste", "62 99999-0002", "web"},
		{"teste", "ig:ana", "web"}, {"chatwoot", "62 99999-0002", "chatwoot"}, {"x", "62 98888-7777", "nenhum"}} {
		t.Setenv(chatwoot.EnvChannel, c[0])
		var got map[string]string
		if code := f.cwDo(t, http.MethodPost, "/canal", map[string]string{"telefone": c[1]}, &got); code != http.StatusOK || got["canal"] != c[2] {
			t.Errorf("%v = %v", c, got)
		}
	}
}

func TestChatwootReplyNeedsPostSale(t *testing.T) {
	f := checkoutServer(t)
	f.s.PostSale.Conversations = nil
	if busy, err := f.s.postSaleHas("6288887777", recoveryClock); err == nil || busy {
		t.Fatal("sem pós-venda para conferir, não responde")
	}
}

func TestChatwootWaitingOnlyOwnConversations(t *testing.T) {
	f, now := checkoutServer(t), recoveryClock
	fake := f.cwOn(t, &now)
	t.Setenv(chatwoot.EnvSecret, cwSecret)
	fake.AddConversation(9, chatwootfake.Inbox, "open", "+5562988887777", true, now.Unix())
	for _, id := range []int64{7, 8, 9, 99} {
		f.s.Chatwoot.Add("", id, now.Add(-time.Minute))
	}
	var w chatwootWaiting
	if f.cwDo(t, http.MethodGet, "", nil, &w); w.Count != 1 {
		t.Fatalf("só a do telefone de teste, em pending: %+v", w)
	}
	fake.Status = http.StatusBadGateway
	if f.cwDo(t, http.MethodGet, "", nil, &w); w.Count != 1 {
		t.Fatalf("sem resposta do Chatwoot, a espera continua: %+v", w)
	}
}
