package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"opdeals/internal/conversations"
)

// G1045: a resposta do agente só entra numa conversa que está com a IA. Com a
// conversa no humano ou encerrada, nada vira rascunho nem vai para a fila, com o
// envio automático ligado ou desligado. Conversa inventada (pedido #9046,
// "Cliente Teste"), modo fila sem rede: nada sai para ninguém.

func agentReplyPath(id string) string {
	return "/api/postsale/agent/conversations/" + id + "/reply"
}

func countStatus(c conversations.Conversation, status string) int {
	n := 0
	for _, m := range c.Messages {
		if m.Status == status {
			n++
		}
	}
	return n
}

func (f *postSaleFixture) agentConversation(t *testing.T, state conversations.State) conversations.Conversation {
	t.Helper()
	return f.fakeConversation(t, state, f.now.Add(6*time.Hour), f.msg(conversations.RoleCustomer, "tem frete pra Goiânia?", conversations.MsgReceived))
}

func (f *postSaleFixture) rawAgentReply(t *testing.T, id, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, agentReplyPath(id), strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	for k, v := range agentAuth() {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	f.s.Handler().ServeHTTP(rec, req)
	return rec
}

func TestG1045ActiveWithoutAutoSendBecomesADraft(t *testing.T) {
	f := openBotServer(t)
	f.s.PostSale.AutoSend = false
	c := f.agentConversation(t, conversations.StateActive)

	rec := f.agentPost(t, agentReplyPath(c.ID), map[string]string{"text": "Tem sim, sai amanhã."})
	if rec.Code != http.StatusOK || decodeBody[map[string]string](t, rec)["status"] != "draft" {
		t.Fatalf("resposta %d %s", rec.Code, rec.Body.String())
	}
	got := f.conv(t, c.ID)
	if countStatus(got, conversations.MsgDraft) != 1 || countStatus(got, conversations.MsgQueued) != 0 {
		t.Fatalf("esperava 1 rascunho e nada na fila: %+v", got.Messages)
	}
	if last := got.Messages[len(got.Messages)-1]; last.Role != conversations.RoleAssistant || last.Text != "Tem sim, sai amanhã." {
		t.Fatalf("último %+v", last)
	}
}

func TestG1045ActiveWithAutoSendGoesToTheQueue(t *testing.T) {
	f := openBotServer(t)
	f.s.PostSale.AutoSend = true
	c := f.agentConversation(t, conversations.StateActive)

	rec := f.agentPost(t, agentReplyPath(c.ID), map[string]string{"text": "Tem sim, sai amanhã."})
	if rec.Code != http.StatusOK || decodeBody[map[string]string](t, rec)["status"] != "queued" {
		t.Fatalf("resposta %d %s", rec.Code, rec.Body.String())
	}
	got := f.conv(t, c.ID)
	if countStatus(got, conversations.MsgQueued) != 1 || countStatus(got, conversations.MsgDraft) != 0 {
		t.Fatalf("esperava 1 na fila e nenhum rascunho: %+v", got.Messages)
	}
	if last := got.Messages[len(got.Messages)-1]; last.Kind != conversations.KindReply {
		t.Fatalf("tipo %q", last.Kind)
	}
	if len(f.sender.all()) != 0 {
		t.Fatalf("modo fila não envia direto: %v", f.sender.all())
	}
}

func TestG1045HumanConversationTakesNothingFromTheAgent(t *testing.T) {
	for _, auto := range []bool{false, true} {
		for _, state := range []conversations.State{conversations.StateHuman, conversations.StateClosed} {
			name := string(state) + map[bool]string{false: "/sem-envio-automatico", true: "/com-envio-automatico"}[auto]
			t.Run(name, func(t *testing.T) {
				f := openBotServer(t)
				f.s.PostSale.AutoSend = auto
				c := f.agentConversation(t, state)
				before := f.conv(t, c.ID)

				rec := f.agentPost(t, agentReplyPath(c.ID), map[string]string{"text": "Tem sim, sai amanhã."})
				if rec.Code != http.StatusConflict {
					t.Fatalf("esperava 409, veio %d %s", rec.Code, rec.Body.String())
				}
				got := f.conv(t, c.ID)
				if len(got.Messages) != len(before.Messages) || got.State != state {
					t.Fatalf("a conversa mudou: %s %+v", got.State, got.Messages)
				}
				if countStatus(got, conversations.MsgDraft) != 0 || countStatus(got, conversations.MsgQueued) != 0 {
					t.Fatalf("entrou rascunho ou fila: %+v", got.Messages)
				}
				if len(f.sender.all()) != 0 {
					t.Fatalf("enviou: %v", f.sender.all())
				}
			})
		}
	}
}

func TestG1045BadTextSavesNothing(t *testing.T) {
	for name, body := range map[string]string{
		"vazio":       "",
		"espacos":     `{"text":"   "}`,
		"sem-texto":   `{}`,
		"quebrado":    `{"text":"oi`,
		"tipo-errado": `{"text":"oi","text":5}`,
	} {
		t.Run(name, func(t *testing.T) {
			f := openBotServer(t)
			f.s.PostSale.AutoSend = true
			c := f.agentConversation(t, conversations.StateActive)

			rec := f.rawAgentReply(t, c.ID, body)
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("esperava 400, veio %d %s", rec.Code, rec.Body.String())
			}
			if got := f.conv(t, c.ID); len(got.Messages) != 1 {
				t.Fatalf("gravou algo: %+v", got.Messages)
			}
		})
	}
}

func TestG1045UnknownConversationIsNotFound(t *testing.T) {
	for _, auto := range []bool{false, true} {
		f := openBotServer(t)
		f.s.PostSale.AutoSend = auto
		rec := f.agentPost(t, agentReplyPath("nao-existe"), map[string]string{"text": "oi"})
		if rec.Code != http.StatusNotFound {
			t.Fatalf("auto=%v: esperava 404, veio %d %s", auto, rec.Code, rec.Body.String())
		}
	}
}
