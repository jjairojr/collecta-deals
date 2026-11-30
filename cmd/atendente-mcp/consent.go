package main

import (
	"context"
	"errors"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// Saída da lista de novidades. Vale em qualquer modo: registrar que a pessoa não quer
// mensagem não envia nada.
type leaveInput struct {
	Telefone string `json:"telefone" jsonschema:"telefone do cliente com DDD"`
}

func (a *app) addConsentTools(s *mcp.Server) {
	mcp.AddTool(s, &mcp.Tool{
		Name:        "registrar_saida",
		Description: "Registra que este cliente não quer mais receber novidades e ofertas da loja. Chame quando ele pedir claramente para sair ou parar de receber (SAIR, PARAR, não quero mais receber). Não envia nada ao cliente.",
	}, a.toolLeave)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "registrar_aceite",
		Description: "Registra que este cliente aceitou receber novidades, depois de você fazer a pergunta das regras e ele responder sim. Passe a resposta exata dele: o servidor recusa se não for um sim claro. Não envia nada ao cliente.",
	}, a.toolAccept)
}

type acceptInput struct {
	Telefone string `json:"telefone" jsonschema:"telefone do cliente com DDD"`
	Resposta string `json:"resposta" jsonschema:"o que o cliente respondeu, exatamente"`
}

func (a *app) toolAccept(ctx context.Context, _ *mcp.CallToolRequest, in acceptInput) (*mcp.CallToolResult, okOutput, error) {
	if a.cfg.Mode == modeDraft {
		return nil, okOutput{}, errors.New("modo rascunho: a pergunta não foi enviada, não há o que registrar")
	}
	out, err := agentPost[acceptInput, okOutput](a, ctx, "consents/accept", in)
	return nil, out, err
}

func (a *app) toolLeave(ctx context.Context, _ *mcp.CallToolRequest, in leaveInput) (*mcp.CallToolResult, okOutput, error) {
	out, err := agentPost[leaveInput, okOutput](a, ctx, "consents/leave", in)
	return nil, out, err
}
