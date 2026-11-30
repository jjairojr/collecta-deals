package main

// Recuperação de pedido do site que não foi pago (Pix expirado ou pagamento recusado).
// Pedido do Jairo de 26/11/2026, no chat do CEO Collecta: "faça precisamos de algo automatico aqui".
// Ele escolheu: só WhatsApp, pelo Atendente; o "Texto 1 (geral)"; sem cupom.
//
// O servidor monta a lista e a mensagem (PR #6 do collecta-deals) e fica desligado até o Jairo
// ligar RECUPERAR_PEDIDOS=1 e RECUPERAR_PEDIDOS_TEXTO no Railway. Desligado, ou com o servidor
// sem a rota, esta ferramenta devolve a lista vazia e o Atendente segue a rodada normal.
//
// Lembrete do Pix ainda válido (pedido do Jairo de 30/11/2026): o item vem com conferir = true e
// sem mensagem; recuperar_conferir pergunta ao servidor se ainda pode e só então traz o texto.

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"opdeals/internal/whatsapp"
)

const rulesRecovery = "recuperacao"

type recoveryOrderOut struct {
	ID       string `json:"id"`
	Numero   int    `json:"numero"`
	Nome     string `json:"primeiroNome"`
	Telefone string `json:"telefone"`
	Motivo   string `json:"motivo,omitempty"`
	Conferir bool   `json:"conferir,omitempty"`
	Mensagem string `json:"mensagem"`
}

type recoveryListOut struct {
	Ligado  bool               `json:"ligado"`
	Fora    bool               `json:"foraDoHorario,omitempty"`
	Pedidos []recoveryOrderOut `json:"pedidos"`
	Aviso   string             `json:"aviso,omitempty"`
	Regras  string             `json:"regras,omitempty"`
}

type recoveryIDInput struct {
	ID string `json:"id" jsonschema:"o id do pedido devolvido por recuperar_pedidos"`
}

type recoveryCheckOut struct {
	Enviar   bool   `json:"enviar"`
	Motivo   string `json:"motivo,omitempty"`
	Mensagem string `json:"mensagem,omitempty"`
}

type recoveryFailedInput struct {
	ID   string `json:"id" jsonschema:"o id do pedido devolvido por recuperar_pedidos"`
	Erro string `json:"erro" jsonschema:"o que a tela do WhatsApp mostrou (número inválido, sem WhatsApp)"`
}

func (a *app) addRecoveryTools(s *mcp.Server) {
	mcp.AddTool(s, &mcp.Tool{
		Name:        "recuperar_pedidos",
		Description: "Lista os pedidos do site que não foram pagos e devem receber agora a mensagem de recuperação (uma por pedido, das 9h às 21h), com o telefone e a mensagem pronta. Item com conferir = true é um Pix que ainda vale: a mensagem só vem por recuperar_conferir. Lista vazia quando a recuperação está desligada ou fora do horário. Quando há pedido, o campo regras diz como enviar.",
	}, a.toolRecoveryList)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "recuperar_conferir",
		Description: "Obrigatório logo antes de mandar o lembrete de um item com conferir = true, com a conversa já aberta. Confere no Mercado Pago se o cliente já pagou. Só envie se vier enviar = true, e exatamente a mensagem que veio.",
	}, a.toolRecoveryCheck)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "recuperar_enviado",
		Description: "Marca que a mensagem de recuperação deste pedido foi enviada e aparece como Entregue no WhatsApp. Uma vez por pedido.",
	}, a.toolRecoverySent)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "recuperar_falhou",
		Description: "Avisa que o número deste pedido não tem WhatsApp ou é inválido. O pedido sai da lista para não tentar de novo.",
	}, a.toolRecoveryFailed)
}

func (a *app) recoverySkipPath() string {
	return filepath.Join(filepath.Dir(a.history.path), "recuperacao-falhou.json")
}

func (a *app) recoverySkipped() map[string]json.RawMessage {
	out := map[string]json.RawMessage{}
	data, err := os.ReadFile(a.recoverySkipPath())
	if err == nil {
		_ = json.Unmarshal(data, &out)
	}
	return out
}

func (a *app) toolRecoveryList(ctx context.Context, _ *mcp.CallToolRequest, _ noInput) (*mcp.CallToolResult, recoveryListOut, error) {
	out := recoveryListOut{Pedidos: []recoveryOrderOut{}}
	if a.cfg.Mode == modeDraft {
		out.Aviso = "modo rascunho: a recuperação não envia nada"
		return nil, out, nil
	}
	data, err := a.agentRequest(ctx, http.MethodGet, "recovery/orders", nil)
	if err != nil {
		// Servidor sem a rota (PR ainda não publicado) ou recuperação desligada: segue a rodada.
		out.Aviso = "recuperação de pedidos desligada ou indisponível no servidor; siga a rodada"
		return nil, out, nil
	}
	var list recoveryListOut
	if err := json.Unmarshal(data, &list); err != nil {
		// Servidor antigo devolve a página do site (HTML) para rota que não conhece.
		out.Aviso = "recuperação de pedidos desligada ou indisponível no servidor; siga a rodada"
		return nil, out, nil
	}
	out.Ligado, out.Fora = list.Ligado, list.Fora
	skipped := a.recoverySkipped()
	for _, p := range list.Pedidos {
		if skipped[p.ID] != nil || strings.TrimSpace(p.Telefone) == "" || (!p.Conferir && strings.TrimSpace(p.Mensagem) == "") {
			continue
		}
		if a.cfg.Mode == modeTest && !a.cfg.TestPhones[whatsapp.PhoneKey(p.Telefone)] {
			continue
		}
		out.Pedidos = append(out.Pedidos, p)
	}
	if len(out.Pedidos) > 0 {
		a.mu.Lock()
		for _, p := range out.Pedidos {
			key := "recuperacao:" + p.ID
			if p.Conferir {
				key = "lembrete:" + p.ID
			}
			a.pending[key] = outboxItem{ID: p.ID, Phone: p.Telefone, Text: p.Mensagem}
		}
		a.mu.Unlock()
		out.Regras = rules[rulesRecovery]
	}
	return nil, out, nil
}

// sameMessage compara duas mensagens sem olhar quebra de linha nem espaço: o WhatsApp
// pode mostrar a mesma mensagem com as linhas juntas.
func sameMessage(a, b string) bool {
	return strings.Join(strings.Fields(a), " ") == strings.Join(strings.Fields(b), " ")
}

// recoveryFailure é o motivo e a hora de uma marca "sem WhatsApp". Marca antiga, sem
// motivo, é só true no arquivo e continua valendo.
type recoveryFailure struct {
	At  string `json:"em"`
	Why string `json:"motivo"`
}

var longDigits = regexp.MustCompile(`\d[\d\s().+-]{6,}\d`)

// toolRecoveryCheck libera o lembrete de um pedido que veio na lista desta rodada (e
// que já passou pelo modo e pelos telefones de teste). O registro no histórico é antes
// do envio, como em autorizar_envio: sem ele a mensagem pareceria escrita pelo Jairo.
func (a *app) toolRecoveryCheck(ctx context.Context, _ *mcp.CallToolRequest, in recoveryIDInput) (*mcp.CallToolResult, recoveryCheckOut, error) {
	if a.cfg.Mode == modeDraft {
		return nil, recoveryCheckOut{Motivo: "modo rascunho: NÃO envie"}, nil
	}
	a.mu.Lock()
	it, ok := a.pending["lembrete:"+in.ID]
	a.mu.Unlock()
	if !ok {
		return nil, recoveryCheckOut{Motivo: "este pedido não está na lista de agora: chame recuperar_pedidos e siga o que vier"}, nil
	}
	key, err := phoneKey(it.Phone)
	if err != nil {
		return nil, recoveryCheckOut{}, err
	}
	data, err := a.agentRequest(ctx, http.MethodPost, "recovery/orders/"+url.PathEscape(in.ID)+"/check", []byte("{}"))
	if err != nil {
		return nil, recoveryCheckOut{Motivo: "não deu para conferir agora: NÃO envie, a próxima rodada tenta de novo"}, nil
	}
	var out recoveryCheckOut
	if err := json.Unmarshal(data, &out); err != nil || (out.Enviar && strings.TrimSpace(out.Mensagem) == "") {
		return nil, recoveryCheckOut{Motivo: "não deu para conferir agora: NÃO envie, a próxima rodada tenta de novo"}, nil
	}
	if !out.Enviar {
		out.Mensagem = ""
		return nil, out, nil
	}
	sent, err := a.history.since(key, a.now().Add(-historyWindow))
	if err != nil {
		return nil, recoveryCheckOut{}, err
	}
	for _, m := range sent {
		if sameMessage(m.Text, out.Mensagem) {
			return nil, out, nil // já registrado numa rodada anterior
		}
	}
	if err := a.history.add(key, out.Mensagem, "recuperacao", a.now()); err != nil {
		return nil, recoveryCheckOut{}, fmt.Errorf("não consegui registrar o envio, NÃO envie: %v", err)
	}
	return nil, out, nil
}

func (a *app) toolRecoverySent(ctx context.Context, _ *mcp.CallToolRequest, in recoveryIDInput) (*mcp.CallToolResult, okOutput, error) {
	if _, err := a.agentRequest(ctx, http.MethodPost, "recovery/orders/"+url.PathEscape(in.ID)+"/sent", []byte("{}")); err != nil {
		return nil, okOutput{}, err
	}
	a.mu.Lock()
	it, ok := a.pending["recuperacao:"+in.ID]
	delete(a.pending, "recuperacao:"+in.ID)
	a.mu.Unlock()
	if ok {
		if key, err := phoneKey(it.Phone); err == nil {
			if err := a.history.add(key, it.Text, "recuperacao", a.now()); err != nil {
				return nil, okOutput{}, fmt.Errorf("envio marcado, mas não consegui registrar no histórico: %v", err)
			}
		}
	}
	return nil, okOutput{OK: true}, nil
}

func (a *app) toolRecoveryFailed(_ context.Context, _ *mcp.CallToolRequest, in recoveryFailedInput) (*mcp.CallToolResult, okOutput, error) {
	skipped := a.recoverySkipped()
	// O motivo da tela costuma trazer o telefone: o número não fica gravado.
	mark, err := json.Marshal(recoveryFailure{At: a.now().In(saoPaulo).Format(time.RFC3339), Why: longDigits.ReplaceAllString(strings.Join(strings.Fields(in.Erro), " "), "#")})
	if err != nil {
		return nil, okOutput{}, err
	}
	skipped[in.ID] = mark
	data, err := json.MarshalIndent(skipped, "", "  ")
	if err != nil {
		return nil, okOutput{}, err
	}
	if err := os.MkdirAll(filepath.Dir(a.recoverySkipPath()), 0o755); err != nil {
		return nil, okOutput{}, err
	}
	if err := os.WriteFile(a.recoverySkipPath(), data, 0o600); err != nil {
		return nil, okOutput{}, err
	}
	return nil, okOutput{OK: true}, nil
}
