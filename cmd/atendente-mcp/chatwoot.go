package main

// Chatwoot: segundo caminho para o WhatsApp da loja, só telefones de teste (pedido do
// Jairo de 30/11/2026). Desligado: sem ATENDENTE_CHATWOOT=1 nada aqui existe, e as
// ferramentas, as regras e o autorizar_envio são os de antes. Ligado, quem decide o
// canal, as travas e o envio é o servidor; o token do Chatwoot nunca vem para cá.

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

//go:embed chatwoot.md
var chatwootRules string

const rulesChatwoot = "chatwoot"

func (a *app) chatwootOn() bool { return a.cfg.Chatwoot && a.cfg.AgentToken != "" }

type cwConversation struct {
	ID       int64  `json:"id"`
	Situacao string `json:"situacao"`
	Janela   bool   `json:"janela_24h"`
	Nome     string `json:"nome,omitempty"`
	Telefone string `json:"telefone"`
}

type cwListOutput struct {
	Ligado    bool             `json:"ligado"`
	Conversas []cwConversation `json:"conversas"`
	Regras    string           `json:"regras,omitempty"`
}

type cwMessage struct {
	ID    int64  `json:"id"`
	De    string `json:"de"`
	Texto string `json:"texto"`
	Em    string `json:"em"`
	File  bool   `json:"tem_arquivo,omitempty"`
}

type cwReadOutput struct {
	Conversa  cwConversation `json:"conversa"`
	Mensagens []cwMessage    `json:"mensagens"`
}

// cwRead é o que se guarda da leitura, para responder só o que foi lido.
type cwRead struct {
	key  string
	last int64
}

type cwIDInput struct {
	Conversa int64 `json:"conversa" jsonschema:"o id da conversa devolvido por cw_conversas"`
}

type cwTextInput struct {
	Conversa int64  `json:"conversa" jsonschema:"o id da conversa devolvido por cw_conversas"`
	Texto    string `json:"texto" jsonschema:"o texto exato"`
}

type cwHumanInput struct {
	Conversa int64  `json:"conversa" jsonschema:"o id da conversa devolvido por cw_conversas"`
	Motivo   string `json:"motivo" jsonschema:"por que a conversa precisa de uma pessoa"`
	Resumo   string `json:"resumo" jsonschema:"resumo curto do que a pessoa quer, sem telefone"`
}

type cwReplyOutput struct {
	Enviado bool   `json:"enviado"`
	Motivo  string `json:"motivo"`
}

type cwModelOutput struct {
	Modelos []string `json:"modelos"`
	Teto    string   `json:"teto"`
	Motivo  string   `json:"motivo"`
}

func (a *app) addChatwootTools(s *mcp.Server) {
	mcp.AddTool(s, &mcp.Tool{
		Name:        "cw_conversas",
		Description: "Lista as conversas do Chatwoot que esperam o atendente (hoje só telefones de teste). Não marca nada e não responde.",
	}, a.toolCwList)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "cw_mensagens",
		Description: "Lê uma conversa do Chatwoot. Obrigatório antes de cw_responder.",
	}, a.toolCwRead)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "cw_responder",
		Description: "Confere todas as travas e envia um balão na conversa do Chatwoot, na mesma chamada. Não use autorizar_envio para esta conversa.",
	}, a.toolCwReply)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "cw_nota",
		Description: "Escreve uma nota interna na conversa do Chatwoot. O cliente não vê.",
	}, a.toolCwNote)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "cw_humano",
		Description: "Passa a conversa do Chatwoot para o Jairo e o avisa no celular. Depois disso o atendente não fala mais nela.",
	}, a.toolCwHuman)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "cw_modelo",
		Description: "Lista os modelos pagos liberados. Hoje nenhum: teto zero.",
	}, a.toolCwModel)
}

func cwPath(id int64, action string) string {
	return fmt.Sprintf("chatwoot/conversas/%d%s", id, action)
}

func cwGet[Out any](a *app, ctx context.Context, path string) (Out, error) {
	var out Out
	data, err := a.agentRequest(ctx, http.MethodGet, path, nil)
	if err != nil {
		return out, err
	}
	return out, json.Unmarshal(data, &out)
}

func (a *app) toolCwList(ctx context.Context, _ *mcp.CallToolRequest, _ noInput) (*mcp.CallToolResult, cwListOutput, error) {
	out, err := cwGet[cwListOutput](a, ctx, "chatwoot/conversas?"+url.Values{"situacao": {"pending"}}.Encode())
	if err != nil {
		return nil, cwListOutput{}, err
	}
	if out.Conversas == nil {
		out.Conversas = []cwConversation{}
	}
	if len(out.Conversas) > 0 {
		out.Regras = chatwootRules
	}
	return nil, out, nil
}

func (a *app) toolCwRead(ctx context.Context, _ *mcp.CallToolRequest, in cwIDInput) (*mcp.CallToolResult, cwReadOutput, error) {
	out, err := cwGet[cwReadOutput](a, ctx, cwPath(in.Conversa, ""))
	if err != nil {
		return nil, cwReadOutput{}, err
	}
	key, err := phoneKey(out.Conversa.Telefone)
	if err != nil {
		return nil, cwReadOutput{}, errors.New("conversa sem telefone: passe para o Jairo")
	}
	if out.Mensagens == nil {
		out.Mensagens = []cwMessage{}
	}
	read := cwRead{key: key}
	for _, m := range out.Mensagens {
		if m.De == "cliente" {
			read.last = m.ID
		}
	}
	a.mu.Lock()
	a.cwRead[in.Conversa] = read
	a.mu.Unlock()
	return nil, out, nil
}

func (a *app) toolCwReply(ctx context.Context, _ *mcp.CallToolRequest, in cwTextInput) (*mcp.CallToolResult, cwReplyOutput, error) {
	text := strings.TrimSpace(in.Texto)
	a.mu.Lock()
	read, ok := a.cwRead[in.Conversa]
	a.mu.Unlock()
	if !ok || read.last == 0 {
		return nil, cwReplyOutput{Motivo: "leia a conversa com cw_mensagens antes de responder"}, nil
	}
	if a.cfg.Mode == modeDraft {
		return nil, cwReplyOutput{Motivo: "modo rascunho: NÃO envie. Deixe o texto em cw_nota e siga"}, nil
	}
	out, err := agentPost[map[string]any, cwReplyOutput](a, ctx, cwPath(in.Conversa, "/resposta"), map[string]any{"texto": text, "ultima_mensagem": read.last})
	if err != nil {
		return nil, cwReplyOutput{}, err
	}
	if out.Enviado {
		// O WhatsApp Web também mostra esta mensagem: sem o registro, pareceria do Jairo.
		if err := a.history.add(read.key, text, "", a.now()); err != nil {
			out.Motivo = "enviado, mas não gravou no histórico: não mande mais nada nesta conversa"
		}
	}
	return nil, out, nil
}

func (a *app) toolCwNote(ctx context.Context, _ *mcp.CallToolRequest, in cwTextInput) (*mcp.CallToolResult, okOutput, error) {
	out, err := agentPost[map[string]string, okOutput](a, ctx, cwPath(in.Conversa, "/nota"), map[string]string{"texto": in.Texto})
	return nil, out, err
}

func (a *app) toolCwHuman(ctx context.Context, _ *mcp.CallToolRequest, in cwHumanInput) (*mcp.CallToolResult, handoffOutput, error) {
	if strings.TrimSpace(in.Motivo) == "" {
		return nil, handoffOutput{}, errors.New("informe o motivo")
	}
	if _, err := agentPost[struct{}, okOutput](a, ctx, cwPath(in.Conversa, "/humano"), struct{}{}); err != nil {
		return nil, handoffOutput{}, err
	}
	// Só o número da conversa: o aviso passa por um serviço de fora.
	body := fmt.Sprintf("Chatwoot, conversa %d: %s\n%s", in.Conversa, strings.TrimSpace(in.Motivo), strings.TrimSpace(in.Resumo))
	if err := a.notify(ctx, "Atendente: assumir conversa", body, "high"); err != nil {
		return nil, handoffOutput{}, err
	}
	return nil, handoffOutput{OK: true, Proximo: "a conversa é do Jairo: não mande mais nada nela"}, nil
}

func (a *app) toolCwModel(context.Context, *mcp.CallToolRequest, noInput) (*mcp.CallToolResult, cwModelOutput, error) {
	return nil, cwModelOutput{Modelos: []string{}, Teto: "R$ 0", Motivo: "nenhum modelo liberado: fora das 24 horas, passe para o Jairo"}, nil
}

// webRefusal diz se o WhatsApp Web não pode responder este telefone. Sem resposta clara
// do servidor, não responde: pior é responder pelos dois.
func (a *app) webRefusal(ctx context.Context, key string) string {
	if !a.chatwootOn() || strings.HasPrefix(key, "ig:") {
		return ""
	}
	out, err := agentPost[map[string]string, struct {
		Canal string `json:"canal"`
	}](a, ctx, "chatwoot/canal", map[string]string{"telefone": key})
	switch {
	case err != nil:
		return "não consegui confirmar quem responde este telefone: NÃO envie, marque como não lida e siga. A próxima rodada tenta de novo."
	case out.Canal == "chatwoot":
		return "este telefone é respondido pelo Chatwoot: NÃO envie pelo WhatsApp Web e siga para a próxima."
	case out.Canal != "web":
		return "canal do WhatsApp desconhecido: NÃO envie, chame o Jairo com chamar_humano e siga."
	}
	return ""
}
