package api

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/conversations"
)

// G1046: devolver a conversa à IA só dentro da janela, encerrar apaga os rascunhos,
// e descartar tira só o rascunho pendente. Conversa inventada (pedido #9046,
// "Cliente Teste"), gravada direto no arquivo de teste. Nada sai para ninguém: o
// envio é o falso do teste, e nenhum caso aqui aprova envio.

func (f *postSaleFixture) fakeConversation(t *testing.T, state conversations.State, windowEnds time.Time, msgs ...conversations.Message) conversations.Conversation {
	t.Helper()
	c, ok, err := f.s.PostSale.Conversations.Create(func([]conversations.Conversation) (conversations.Conversation, bool) {
		return conversations.Conversation{
			Phone: "5562900009046", Name: "Cliente Teste", OrderNumber: 9046, State: state,
			SentAt: f.now.Add(-time.Hour), WindowEndsAt: windowEnds, LastInboundAt: f.now.Add(-10 * time.Minute), Messages: msgs,
		}, true
	})
	if err != nil || !ok {
		t.Fatalf("conversa de teste: %v %v", ok, err)
	}
	return c
}

func (f *postSaleFixture) msg(role, text, status string) conversations.Message {
	return conversations.NewMessage(role, text, status, f.now.Add(-5*time.Minute))
}

func (f *postSaleFixture) convAction(t *testing.T, id, action string) (int, string) {
	t.Helper()
	rec := f.do(t, http.MethodPost, "/api/conversations/"+id+"/"+action, nil, admin())
	return rec.Code, rec.Body.String()
}

func (f *postSaleFixture) conv(t *testing.T, id string) conversations.Conversation {
	t.Helper()
	c, err := f.s.PostSale.Conversations.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func drafts(c conversations.Conversation) int {
	n := 0
	for _, m := range c.Messages {
		if m.Status == conversations.MsgDraft {
			n++
		}
	}
	return n
}

func TestG1046ReleaseInsideTheWindowGoesBackToTheAI(t *testing.T) {
	f := postSaleServer(t)
	c := f.fakeConversation(t, conversations.StateHuman, f.now.Add(2*time.Hour), f.msg(conversations.RoleCustomer, "tem mais?", conversations.MsgReceived))
	if code, body := f.convAction(t, c.ID, "release"); code != http.StatusOK {
		t.Fatalf("devolver dentro da janela: %d %s", code, body)
	}
	got := f.conv(t, c.ID)
	last := got.Messages[len(got.Messages)-1]
	if got.State != conversations.StateActive || last.Role != conversations.RoleSystem || last.Text != "conversa devolvida para a IA" {
		t.Fatalf("depois de devolver: estado %s, última %+v", got.State, last)
	}
}

func TestG1046ReleaseAtTheLastMomentStillWorks(t *testing.T) {
	f := postSaleServer(t)
	c := f.fakeConversation(t, conversations.StateHuman, f.now)
	if code, body := f.convAction(t, c.ID, "release"); code != http.StatusOK {
		t.Fatalf("devolver no último instante da janela: %d %s", code, body)
	}
}

func TestG1046ReleaseOutsideTheWindowIsRefused(t *testing.T) {
	for _, tc := range []struct {
		name string
		ends func(now time.Time) time.Time
	}{
		{"janela fechada há 1 ns", func(now time.Time) time.Time { return now.Add(-time.Nanosecond) }},
		{"janela fechada há 1 h", func(now time.Time) time.Time { return now.Add(-time.Hour) }},
		{"sem janela", func(time.Time) time.Time { return time.Time{} }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := postSaleServer(t)
			c := f.fakeConversation(t, conversations.StateHuman, tc.ends(f.now))
			code, body := f.convAction(t, c.ID, "release")
			if code != http.StatusConflict || !strings.Contains(body, "a janela de 12h já fechou") {
				t.Fatalf("devolver fora da janela: %d %s", code, body)
			}
			if got := f.conv(t, c.ID); got.State != conversations.StateHuman || len(got.Messages) != 0 {
				t.Fatalf("a recusa mudou a conversa: %s, %d mensagens", got.State, len(got.Messages))
			}
		})
	}
}

func TestG1046ReleaseOnlyFromTheHuman(t *testing.T) {
	for _, state := range []conversations.State{conversations.StateActive, conversations.StateWait, conversations.StateClosed} {
		t.Run(string(state), func(t *testing.T) {
			f := postSaleServer(t)
			c := f.fakeConversation(t, state, f.now.Add(2*time.Hour))
			code, body := f.convAction(t, c.ID, "release")
			if code != http.StatusConflict || !strings.Contains(body, "a conversa não está com você") {
				t.Fatalf("devolver de %s: %d %s", state, code, body)
			}
			if got := f.conv(t, c.ID); got.State != state {
				t.Fatalf("estado mudou para %s", got.State)
			}
		})
	}
}

func TestG1046CloseDropsTheDraftsAndNothingCanBeApproved(t *testing.T) {
	f := postSaleServer(t)
	c := f.fakeConversation(t, conversations.StateActive, f.now.Add(2*time.Hour),
		f.msg(conversations.RoleCustomer, "quero ver mais", conversations.MsgReceived),
		f.msg(conversations.RoleAssistant, "rascunho antigo", conversations.MsgDraft),
		f.msg(conversations.RoleAssistant, "resposta enviada", conversations.MsgSent),
		f.msg(conversations.RoleAssistant, "rascunho pendente", conversations.MsgDraft),
	)
	if code, body := f.convAction(t, c.ID, "close"); code != http.StatusOK {
		t.Fatalf("encerrar: %d %s", code, body)
	}
	got := f.conv(t, c.ID)
	if got.State != conversations.StateClosed || drafts(got) != 0 {
		t.Fatalf("depois de encerrar: estado %s, rascunhos %d", got.State, drafts(got))
	}
	texts := []string{}
	for _, m := range got.Messages {
		texts = append(texts, m.Text)
	}
	if want := "quero ver mais|resposta enviada|conversa encerrada"; strings.Join(texts, "|") != want {
		t.Fatalf("mensagens = %q, quero %q", strings.Join(texts, "|"), want)
	}
	if code, body := f.convAction(t, c.ID, "approve"); code != http.StatusConflict {
		t.Fatalf("aprovar depois de encerrar: %d %s", code, body)
	}
	if sent := f.sender.all(); len(sent) != 0 {
		t.Fatalf("saiu mensagem de conversa encerrada: %+v", sent)
	}
}

func TestG1046DiscardTakesOnlyThePendingDraft(t *testing.T) {
	f := postSaleServer(t)
	c := f.fakeConversation(t, conversations.StateActive, f.now.Add(2*time.Hour),
		f.msg(conversations.RoleCustomer, "tem a Nami?", conversations.MsgReceived),
		f.msg(conversations.RoleAssistant, "tenho sim", conversations.MsgSent),
		// O agente respondeu 2 vezes sem envio automático: ficam 2 rascunhos.
		f.msg(conversations.RoleAssistant, "rascunho antigo", conversations.MsgDraft),
		f.msg(conversations.RoleAssistant, "rascunho pendente", conversations.MsgDraft),
	)
	if code, body := f.convAction(t, c.ID, "discard"); code != http.StatusOK {
		t.Fatalf("descartar: %d %s", code, body)
	}
	got := f.conv(t, c.ID)
	if got.State != conversations.StateActive || len(got.Messages) != 3 || drafts(got) != 1 ||
		got.Messages[1].Text != "tenho sim" || got.Messages[2].Text != "rascunho antigo" {
		t.Fatalf("descartar levou mais que o rascunho pendente: estado %s, mensagens %+v", got.State, got.Messages)
	}
	if code, body := f.convAction(t, c.ID, "discard"); code != http.StatusOK {
		t.Fatalf("descartar o rascunho antigo: %d %s", code, body)
	}
	got = f.conv(t, c.ID)
	if got.State != conversations.StateActive || len(got.Messages) != 2 || drafts(got) != 0 || got.Messages[1].Text != "tenho sim" {
		t.Fatalf("depois do 2º descarte: estado %s, mensagens %+v", got.State, got.Messages)
	}
	code, body := f.convAction(t, c.ID, "discard")
	if code != http.StatusConflict || !strings.Contains(body, "nada para descartar") {
		t.Fatalf("descartar sem rascunho: %d %s", code, body)
	}
	if again := f.conv(t, c.ID); len(again.Messages) != 2 {
		t.Fatalf("a recusa mudou as mensagens: %+v", again.Messages)
	}
	if sent := f.sender.all(); len(sent) != 0 {
		t.Fatalf("descartar mandou mensagem: %+v", sent)
	}
}
