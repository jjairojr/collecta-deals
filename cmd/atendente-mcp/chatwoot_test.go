package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"sync"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type cwServer struct {
	mu    sync.Mutex
	calls []string
	canal string
	sent  bool
	fail  bool
}

func (c *cwServer) handle(w http.ResponseWriter, r *http.Request) {
	c.mu.Lock()
	defer c.mu.Unlock()
	raw, _ := io.ReadAll(r.Body)
	path := strings.TrimPrefix(r.URL.Path, "/api/postsale/agent/chatwoot")
	c.calls = append(c.calls, r.Method+" "+path+" "+string(raw))
	if c.fail || r.Header.Get("Authorization") != "Bearer "+testToken {
		http.Error(w, "fora", http.StatusBadGateway)
		return
	}
	var out any
	switch path {
	case "/canal":
		out = map[string]string{"canal": c.canal}
	case "/conversas":
		out = map[string]any{"ligado": true, "conversas": []any{map[string]any{"id": 7, "situacao": "pending", "janela_24h": true, "nome": "Ana", "telefone": "+5562988887777"}}}
	case "/conversas/7":
		out = map[string]any{"conversa": map[string]any{"id": 7, "telefone": "+5562988887777"}, "mensagens": []any{
			map[string]any{"id": 1, "de": "cliente", "texto": "oi"}, map[string]any{"id": 2, "de": "loja", "texto": "oi!"}, map[string]any{"id": 3, "de": "cliente", "texto": "tem?"}, map[string]any{"id": 4, "de": "nota interna"}}}
	case "/conversas/7/resposta":
		out = map[string]any{"enviado": c.sent, "motivo": "x"}
	case "/conversas/7/nota", "/conversas/7/humano":
		out = map[string]bool{"ok": true}
	default:
		http.NotFound(w, r)
		return
	}
	_ = json.NewEncoder(w).Encode(out)
}

func (c *cwServer) last() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.calls) == 0 {
		return ""
	}
	return c.calls[len(c.calls)-1]
}

// newCw abre o Atendente com o Chatwoot ligado ou não.
func newCw(t *testing.T, mode string, on bool, c *cwServer) *fixture {
	t.Helper()
	f := newFixtureWith(t, mode, testToken, c.handle)
	f.app.cfg.Chatwoot = on
	serverSide, clientSide := mcp.NewInMemoryTransports()
	if _, err := f.app.server().Connect(context.Background(), serverSide, nil); err != nil {
		t.Fatal(err)
	}
	session, err := mcp.NewClient(&mcp.Implementation{Name: "teste"}, nil).Connect(context.Background(), clientSide, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = session.Close() })
	f.session = session
	return f
}

func cwTools(t *testing.T, f *fixture) string {
	t.Helper()
	res, err := f.session.ListTools(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, tool := range res.Tools {
		if strings.HasPrefix(tool.Name, "cw_") {
			names = append(names, tool.Name)
		}
	}
	sort.Strings(names)
	return strings.Join(names, ",")
}

func TestChatwootOffChangesNothing(t *testing.T) {
	c := &cwServer{canal: "chatwoot"}
	f := newCw(t, modeLive, false, c)
	if got := cwTools(t, f); got != "" {
		t.Fatal(got)
	}
	m, _ := callTool[modeOutput](t, f, "modo", nil)
	if m.Regras != rules[rulesRound] || m.Versao != rulesVersion || strings.Contains(instructions, "cw_") {
		t.Fatal("regras mudaram desligado")
	}
	if _, errText := callTool[rulesOutput](t, f, "regras", map[string]string{"secao": "chatwoot"}); errText == "" {
		t.Fatal("seção existe desligada")
	}
	if out, _ := callTool[authorizeOutput](t, f, "autorizar_envio", map[string]string{"telefone": "62 98888-7777", "texto": "Oi"}); !out.Enviar || c.last() != "" {
		t.Fatalf("%+v %s", out, c.last())
	}
	for raw, want := range map[string]bool{"": false, "0": false, "true": false, "1": true} {
		cfg, err := loadConfig(func(k string) string { return map[string]string{"NTFY_TOPIC": "a", "ATENDENTE_CHATWOOT": raw}[k] })
		if err != nil || cfg.Chatwoot != want {
			t.Errorf("%q: %v %v", raw, cfg.Chatwoot, err)
		}
	}
	f.app.cfg.Chatwoot, f.app.cfg.AgentToken = true, ""
	if f.app.chatwootOn() {
		t.Fatal("sem o token do servidor não liga")
	}
}

func TestChatwootOnAnnouncesRules(t *testing.T) {
	f := newCw(t, modeLive, true, &cwServer{})
	if got := cwTools(t, f); got != "cw_conversas,cw_humano,cw_mensagens,cw_modelo,cw_nota,cw_responder" {
		t.Fatal(got)
	}
	m, _ := callTool[modeOutput](t, f, "modo", nil)
	if m.Versao != rulesVersion+"+cw" || !strings.HasPrefix(m.Regras, rules[rulesRound]) || !strings.HasSuffix(m.Regras, chatwootRules) {
		t.Fatal(m.Versao)
	}
	r, errText := callTool[rulesOutput](t, f, "regras", map[string]string{"secao": "chatwoot"})
	if errText != "" || r.Regras != chatwootRules {
		t.Fatal(errText)
	}
	for _, want := range []string{"link do site", "desconto, reclamação e quem quer vender vão para o Jairo", "NÃO\n   chame `autorizar_envio`", "o teto é zero", "não responda pelo WhatsApp Web no lugar"} {
		if !strings.Contains(chatwootRules, want) {
			t.Errorf("sem %q", want)
		}
	}
	list, _ := callTool[cwListOutput](t, f, "cw_conversas", nil)
	if !list.Ligado || len(list.Conversas) != 1 || list.Regras != chatwootRules {
		t.Fatalf("%+v", list)
	}
	model, _ := callTool[cwModelOutput](t, f, "cw_modelo", nil)
	if len(model.Modelos) != 0 || model.Teto != "R$ 0" {
		t.Fatalf("%+v", model)
	}
}

func TestChatwootReplyOnlyWhatWasRead(t *testing.T) {
	c := &cwServer{sent: true}
	f := newCw(t, modeLive, true, c)
	in := cwTextInput{Conversa: 7, Texto: " temos sim "}
	out, _ := callWith[cwTextInput, cwReplyOutput](t, f, "cw_responder", in)
	if out.Enviado || !strings.Contains(out.Motivo, "cw_mensagens") || c.last() != "" {
		t.Fatalf("%+v %s", out, c.last())
	}
	if _, errText := callWith[cwIDInput, cwReadOutput](t, f, "cw_mensagens", cwIDInput{7}); errText != "" {
		t.Fatal(errText)
	}
	if out, _ = callWith[cwTextInput, cwReplyOutput](t, f, "cw_responder", in); !out.Enviado || c.last() != `POST /conversas/7/resposta {"texto":"temos sim","ultima_mensagem":3}` {
		t.Fatalf("%+v %s", out, c.last())
	}
	h, _ := callTool[historyOutput](t, f, "historico_bot", map[string]string{"telefone": "62 98888-7777"})
	if len(h.Mensagens) != 1 || h.Mensagens[0].Texto != "temos sim" {
		t.Fatalf("o WhatsApp Web precisa saber que foi o robô: %+v", h)
	}
	c.sent = false
	in.Texto = "outro"
	out, _ = callWith[cwTextInput, cwReplyOutput](t, f, "cw_responder", in)
	h, _ = callTool[historyOutput](t, f, "historico_bot", map[string]string{"telefone": "62 98888-7777"})
	if out.Enviado || out.Motivo != "x" || len(h.Mensagens) != 1 {
		t.Fatalf("%+v %+v", out, h)
	}

	d := &cwServer{sent: true}
	f = newCw(t, modeDraft, true, d)
	_, _ = callWith[cwIDInput, cwReadOutput](t, f, "cw_mensagens", cwIDInput{7})
	if out, _ = callWith[cwTextInput, cwReplyOutput](t, f, "cw_responder", in); out.Enviado || strings.Contains(d.last(), "resposta") {
		t.Fatalf("rascunho: %+v", out)
	}
}

func TestChatwootNoteAndHuman(t *testing.T) {
	c := &cwServer{}
	f := newCw(t, modeLive, true, c)
	if out, _ := callWith[cwTextInput, okOutput](t, f, "cw_nota", cwTextInput{7, "ver preço"}); !out.OK || c.last() != `POST /conversas/7/nota {"texto":"ver preço"}` {
		t.Fatalf("%+v %s", out, c.last())
	}
	in := cwHumanInput{Conversa: 7, Motivo: "desconto", Resumo: "quer desconto no box"}
	if out, _ := callWith[cwHumanInput, handoffOutput](t, f, "cw_humano", in); !out.OK || c.last() != "POST /conversas/7/humano {}" {
		t.Fatalf("%+v %s", out, c.last())
	}
	p := f.pushed()
	if len(p) != 1 || p[0].priority != "high" || strings.Contains(p[0].body, "8888") || strings.Contains(p[0].body, "Ana") {
		t.Fatalf("%+v", p)
	}
	if _, errText := callWith[cwHumanInput, handoffOutput](t, f, "cw_humano", cwHumanInput{Conversa: 7}); errText == "" {
		t.Fatal("sem motivo")
	}
	c.fail = true
	if _, errText := callWith[cwHumanInput, handoffOutput](t, f, "cw_humano", in); errText == "" || len(f.pushed()) != 1 {
		t.Fatal("se a situação não mudou, é erro")
	}
}

func TestWebAsksWhoAnswers(t *testing.T) {
	for _, c := range []struct {
		canal, phone, want string
		fail, send         bool
	}{
		{"web", "62 99999-1111", "", false, true},
		{"chatwoot", "62 99999-1111", "respondido pelo Chatwoot", false, false},
		{"nenhum", "62 99999-1111", "desconhecido", false, false},
		{"", "62 99999-1111", "desconhecido", false, false},
		{"web", "62 99999-1111", "não consegui confirmar", true, false},
		{"chatwoot", "ig:ana", "", true, true},
	} {
		srv := &cwServer{canal: c.canal, fail: c.fail}
		f := newCw(t, modeLive, true, srv)
		out, errText := callTool[authorizeOutput](t, f, "autorizar_envio", map[string]string{"telefone": c.phone, "texto": "Oi"})
		if errText != "" || out.Enviar != c.send || !strings.Contains(out.Motivo, c.want) {
			t.Errorf("%+v: %+v %s", c, out, errText)
		}
		h, _ := callTool[historyOutput](t, f, "historico_bot", map[string]string{"telefone": c.phone})
		if (len(h.Mensagens) == 1) != c.send {
			t.Errorf("%+v: histórico %+v", c, h)
		}
	}
	old := httptest.NewServer(http.NotFoundHandler())
	defer old.Close()
	f := newCw(t, modeLive, true, &cwServer{})
	f.app.cfg.OpdealsURL = old.URL
	if out, _ := callTool[authorizeOutput](t, f, "autorizar_envio", map[string]string{"telefone": "62 99999-1111", "texto": "Oi"}); out.Enviar {
		t.Fatal("servidor sem a rota não libera")
	}
}
