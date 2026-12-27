package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"opdeals/internal/conversations"
)

// D-COB: o pedido de ajuda do atendente (OpenBot) só vale para uma conversa que
// existe e que não foi encerrada. Sem isso, o painel responde "ok" e ninguém
// assume a conversa, ou uma conversa encerrada volta para o humano.

// dcobRaw manda o corpo como está, para testar JSON quebrado ou com tipo errado.
func (f *checkoutFixture) dcobRaw(t *testing.T, method, path, body string, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	f.s.Handler().ServeHTTP(rec, req)
	return rec
}

func handoffPath(id string) string {
	return "/api/postsale/agent/conversations/" + id + "/handoff"
}

func TestDCOBHandoffUnknownConversationIs404AndSavesNothing(t *testing.T) {
	f := openBotServer(t)
	before := f.deliveredOffer(t)

	rec := f.agentPost(t, handoffPath("conversa-inventada"), map[string]string{"reason": "quer falar com alguém"})
	if rec.Code != http.StatusNotFound {
		t.Fatalf("conversa inexistente: %d %s", rec.Code, rec.Body.String())
	}
	if got := decodeBody[map[string]any](t, rec); got["ok"] != nil || got["error"] != "conversa não encontrada" {
		t.Fatalf("corpo %+v", got)
	}
	after := f.only(t)
	if after.State != before.State || len(after.Messages) != len(before.Messages) {
		t.Fatalf("a conversa real mudou: %s/%d -> %s/%d", before.State, len(before.Messages), after.State, len(after.Messages))
	}
}

func TestDCOBHandoffClosedConversationIs409AndStaysClosed(t *testing.T) {
	f := openBotServer(t)
	c := f.deliveredOffer(t)
	closed, err := f.s.PostSale.Conversations.Transact(c.ID, func(cv *conversations.Conversation) error {
		cv.State = conversations.StateClosed
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}

	rec := f.agentPost(t, handoffPath(c.ID), map[string]string{"reason": "quer falar com alguém"})
	if rec.Code != http.StatusConflict {
		t.Fatalf("conversa encerrada: %d %s", rec.Code, rec.Body.String())
	}
	if got := decodeBody[map[string]any](t, rec); got["error"] != "conversa encerrada" {
		t.Fatalf("corpo %+v", got)
	}
	after := f.only(t)
	if after.State != conversations.StateClosed || len(after.Messages) != len(closed.Messages) {
		t.Fatalf("conversa encerrada mudou: %s, %d mensagens (antes %d)", after.State, len(after.Messages), len(closed.Messages))
	}
}

func TestDCOBHandoffOpenConversationGoesToHumanWithReason(t *testing.T) {
	cases := []struct {
		name, reason, want string
	}{
		{"com motivo", "  pediu troca de endereço  ", "IA passou para você: pediu troca de endereço"},
		{"motivo vazio", "   ", "IA passou para você: o atendente pediu ajuda"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := openBotServer(t)
			c := f.deliveredOffer(t)
			rec := f.agentPost(t, handoffPath(c.ID), map[string]string{"reason": tc.reason})
			if rec.Code != http.StatusOK {
				t.Fatalf("handoff %d %s", rec.Code, rec.Body.String())
			}
			if got := decodeBody[map[string]bool](t, rec); !got["ok"] {
				t.Fatalf("corpo %+v", got)
			}
			after := f.only(t)
			if after.State != conversations.StateHuman || len(after.Messages) != len(c.Messages)+1 {
				t.Fatalf("estado %s, %d mensagens (antes %d)", after.State, len(after.Messages), len(c.Messages))
			}
			last := after.Messages[len(after.Messages)-1]
			if last.Role != conversations.RoleSystem || last.Text != tc.want {
				t.Fatalf("aviso %s %q, quero %q", last.Role, last.Text, tc.want)
			}
		})
	}
}

func TestDCOBHandoffBrokenBodyIs400(t *testing.T) {
	f := openBotServer(t)
	c := f.deliveredOffer(t)
	rec := f.dcobRaw(t, http.MethodPost, handoffPath(c.ID), "{quebrado", agentAuth())
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("corpo quebrado: %d %s", rec.Code, rec.Body.String())
	}
	if after := f.only(t); after.State != c.State || len(after.Messages) != len(c.Messages) {
		t.Fatalf("conversa mudou com corpo quebrado: %s", after.State)
	}
}
