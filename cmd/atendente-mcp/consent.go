package main

import (
	"context"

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
}

func (a *app) toolLeave(ctx context.Context, _ *mcp.CallToolRequest, in leaveInput) (*mcp.CallToolResult, okOutput, error) {
	out, err := agentPost[leaveInput, okOutput](a, ctx, "consents/leave", in)
	return nil, out, err
}
