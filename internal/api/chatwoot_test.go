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
