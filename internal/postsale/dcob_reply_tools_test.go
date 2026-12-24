package postsale

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"

	"opdeals/internal/conversations"
	"opdeals/internal/orders"
)

// D-COB 3, item 3: Claude.Reply com runTool e textOf, a resposta da IA ao
// cliente no transporte "cloud". O que o teste prende: cada ferramenta pedida
// chama a ferramenta certa da loja, com os itens certos; erro de ferramenta
// volta para a IA como erro; "chamar_humano", recusa e conversa sem fim passam
// a conversa para o humano. Dados inventados.

type dcobToolbox struct {
	mu        sync.Mutex
	searches  []string
	statuses  int
	links     [][]conversations.LinkLine
	searchErr error
	linkErr   error
}

func (b *dcobToolbox) SearchStock(query string) (string, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.searches = append(b.searches, query)
	if b.searchErr != nil {
		return "", b.searchErr
	}
	return `[{"sku":"inv-1","nome":"Carta Inventada 1"}]`, nil
}

func (b *dcobToolbox) OrderStatus() (string, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.statuses++
	return `{"numero":9001,"status":"paid"}`, nil
}

func (b *dcobToolbox) ComplementLink(lines []conversations.LinkLine) (string, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.links = append(b.links, lines)
	if b.linkErr != nil {
		return "", b.linkErr
	}
	return "https://loja.invalid/complemento/inventado", nil
}

func dcobReplyInput() ReplyInput {
	return ReplyInput{
		FirstName:   "Cliente",
		OrderNumber: 9001,
		Bought:      []orders.Line{{SKU: "inv-comprou", Name: "Carta Inventada A", Qty: 1, UnitBRL: 100}},
		Turns: []Turn{
			{Role: conversations.RoleAssistant, Text: "Oi Cliente! Quer aproveitar o mesmo frete?"},
			{Role: conversations.RoleCustomer, Text: "quero a carta inventada 1"},
		},
	}
}

// dcobToolResult acha o tool_result com esse id na última mensagem do pedido.
func dcobToolResult(t *testing.T, req map[string]any, id string) (string, bool) {
	t.Helper()
	blocks, _ := dcobDig(req, "messages", -1, "content").([]any)
	for _, b := range blocks {
		if dcobDig(b, "type") != "tool_result" || dcobDig(b, "tool_use_id") != id {
			continue
		}
		isErr, _ := dcobDig(b, "is_error").(bool)
		switch c := dcobDig(b, "content").(type) {
		case string:
			return c, isErr
		case []any:
			var sb strings.Builder
			for _, part := range c {
				s, _ := dcobDig(part, "text").(string)
				sb.WriteString(s)
			}
			return sb.String(), isErr
		}
	}
	t.Fatalf("sem tool_result %q na última mensagem: %v", id, blocks)
	return "", false
}

func TestDCOBReplyPlainTextIsTrimmedAndKeepsAI(t *testing.T) {
	fake, c := newDCOBFakeClaude(t, dcobMessage("end_turn", dcobText("  Oi Cliente, "), dcobText("tenho sim!  \n")))
	box := &dcobToolbox{}
	out, err := c.Reply(context.Background(), dcobReplyInput(), box)
	if err != nil {
		t.Fatal(err)
	}
	if out.Text != "Oi Cliente, tenho sim!" || out.Handoff {
		t.Fatalf("resposta = %+v, queria texto aparado e sem humano", out)
	}
	calls := fake.calls()
	if len(calls) != 1 {
		t.Fatalf("chamadas = %d, queria 1", len(calls))
	}
	tools, _ := dcobDig(calls[0], "tools").([]any)
	names := make([]string, 0, len(tools))
	for _, tl := range tools {
		s, _ := dcobDig(tl, "name").(string)
		names = append(names, s)
	}
	if strings.Join(names, ",") != "buscar_estoque,status_pedido,gerar_link_complemento,chamar_humano" {
		t.Fatalf("ferramentas oferecidas = %v", names)
	}
	system, _ := dcobDig(calls[0], "system", 0, "text").(string)
	if !strings.Contains(system, `"pedido":9001`) || !strings.Contains(system, "Carta Inventada A") {
		t.Fatalf("instrução sem os dados do pedido: %s", system)
	}
}

func TestDCOBReplyRunsEachToolAndSendsResultBack(t *testing.T) {
	fake, c := newDCOBFakeClaude(t,
		dcobMessage("tool_use",
			dcobToolUse("tu_busca", "buscar_estoque", map[string]any{"consulta": "carta inventada 1"}),
			dcobToolUse("tu_status", "status_pedido", map[string]any{}),
		),
		dcobMessage("tool_use",
			dcobToolUse("tu_link", "gerar_link_complemento", map[string]any{"itens": []any{
				map[string]any{"sku": "inv-1", "qtd": 2},
				map[string]any{"sku": "inv-2", "qtd": 1},
			}}),
		),
		dcobMessage("end_turn", dcobText("Segue o link: https://loja.invalid/complemento/inventado")),
	)
	box := &dcobToolbox{}
	out, err := c.Reply(context.Background(), dcobReplyInput(), box)
	if err != nil {
		t.Fatal(err)
	}
	if out.Handoff || !strings.Contains(out.Text, "complemento/inventado") {
		t.Fatalf("resposta = %+v", out)
	}
	if len(box.searches) != 1 || box.searches[0] != "carta inventada 1" || box.statuses != 1 {
		t.Fatalf("busca %v, status %d", box.searches, box.statuses)
	}
	if len(box.links) != 1 || len(box.links[0]) != 2 ||
		box.links[0][0] != (conversations.LinkLine{SKU: "inv-1", Qty: 2}) ||
		box.links[0][1] != (conversations.LinkLine{SKU: "inv-2", Qty: 1}) {
		t.Fatalf("link pedido com %v, queria inv-1 x2 e inv-2 x1", box.links)
	}
	calls := fake.calls()
	if len(calls) != 3 {
		t.Fatalf("chamadas = %d, queria 3", len(calls))
	}
	if res, isErr := dcobToolResult(t, calls[1], "tu_busca"); isErr || !strings.Contains(res, "inv-1") {
		t.Fatalf("resultado da busca = %q erro=%v", res, isErr)
	}
	if res, isErr := dcobToolResult(t, calls[1], "tu_status"); isErr || !strings.Contains(res, `"status":"paid"`) {
		t.Fatalf("resultado do status = %q erro=%v", res, isErr)
	}
	if res, isErr := dcobToolResult(t, calls[2], "tu_link"); isErr || res != "https://loja.invalid/complemento/inventado" {
		t.Fatalf("resultado do link = %q erro=%v", res, isErr)
	}
}

func TestDCOBRunToolErrorsGoBackAsErrors(t *testing.T) {
	cases := []struct {
		name, tool, raw string
		box             *dcobToolbox
		want            string
	}{
		{"busca falhou", "buscar_estoque", `{"consulta":"x"}`, &dcobToolbox{searchErr: errors.New("estoque fora do ar")}, "estoque fora do ar"},
		{"link recusado", "gerar_link_complemento", `{"itens":[{"sku":"inv-9","qtd":1}]}`, &dcobToolbox{linkErr: errors.New("janela fechada")}, "janela fechada"},
		{"busca com tipo errado", "buscar_estoque", `{"consulta":5}`, &dcobToolbox{}, "entrada inválida"},
		{"link com qtd em texto", "gerar_link_complemento", `{"itens":[{"sku":"inv-1","qtd":"duas"}]}`, &dcobToolbox{}, "entrada inválida"},
		{"humano com motivo errado", "chamar_humano", `{"motivo":7}`, &dcobToolbox{}, "entrada inválida"},
		{"ferramenta desconhecida", "dar_desconto", `{}`, &dcobToolbox{}, "ferramenta desconhecida: dar_desconto"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var out Reply
			res, isErr := runTool(tc.tool, tc.raw, tc.box, &out)
			if !isErr || !strings.Contains(res, tc.want) {
				t.Fatalf("runTool = %q erro=%v, queria erro com %q", res, isErr, tc.want)
			}
			if out.Handoff {
				t.Fatalf("erro de ferramenta não pode passar para o humano: %+v", out)
			}
			if tc.name == "link com qtd em texto" && len(tc.box.links) != 0 {
				t.Fatalf("entrada inválida não pode gerar link: %v", tc.box.links)
			}
		})
	}
}

func TestDCOBReplyToolErrorReachesTheAI(t *testing.T) {
	fake, c := newDCOBFakeClaude(t,
		dcobMessage("tool_use", dcobToolUse("tu_link", "gerar_link_complemento", map[string]any{"itens": []any{map[string]any{"sku": "inv-1", "qtd": 1}}})),
		dcobMessage("end_turn", dcobText("Não deu para gerar o link agora.")),
	)
	out, err := c.Reply(context.Background(), dcobReplyInput(), &dcobToolbox{linkErr: errors.New("janela fechada")})
	if err != nil {
		t.Fatal(err)
	}
	if out.Handoff || out.Text != "Não deu para gerar o link agora." {
		t.Fatalf("resposta = %+v", out)
	}
	if res, isErr := dcobToolResult(t, fake.calls()[1], "tu_link"); !isErr || res != "janela fechada" {
		t.Fatalf("resultado = %q erro=%v, queria erro \"janela fechada\"", res, isErr)
	}
}

func TestDCOBReplyCallHumanKeepsReason(t *testing.T) {
	fake, c := newDCOBFakeClaude(t,
		dcobMessage("tool_use", dcobToolUse("tu_humano", "chamar_humano", map[string]any{"motivo": "pediu desconto"})),
		dcobMessage("end_turn", dcobText("Vou chamar o responsável da loja.")),
	)
	out, err := c.Reply(context.Background(), dcobReplyInput(), &dcobToolbox{})
	if err != nil {
		t.Fatal(err)
	}
	if !out.Handoff || out.HandoffReason != "pediu desconto" || out.Text != "Vou chamar o responsável da loja." {
		t.Fatalf("resposta = %+v, queria humano com o motivo e o aviso ao cliente", out)
	}
	if res, isErr := dcobToolResult(t, fake.calls()[1], "tu_humano"); isErr || !strings.HasPrefix(res, "ok:") {
		t.Fatalf("resultado = %q erro=%v", res, isErr)
	}
}

func TestDCOBReplyRefusalGoesToHuman(t *testing.T) {
	_, c := newDCOBFakeClaude(t, dcobMessage("refusal", dcobText("texto que não pode sair")))
	out, err := c.Reply(context.Background(), dcobReplyInput(), &dcobToolbox{})
	if err != nil {
		t.Fatal(err)
	}
	if !out.Handoff || out.HandoffReason != "o modelo recusou responder" || out.Text != "" {
		t.Fatalf("resposta = %+v, queria humano e nenhum texto", out)
	}
}

func TestDCOBReplyEndlessToolsGoToHuman(t *testing.T) {
	t.Run("sem motivo", func(t *testing.T) {
		fake, c := newDCOBFakeClaude(t, dcobMessage("tool_use", dcobToolUse("tu_status", "status_pedido", map[string]any{})))
		out, err := c.Reply(context.Background(), dcobReplyInput(), &dcobToolbox{})
		if err != nil {
			t.Fatal(err)
		}
		if !out.Handoff || out.HandoffReason != "o assistente não conseguiu fechar a resposta" || out.Text != "" {
			t.Fatalf("resposta = %+v, queria humano e nenhum texto", out)
		}
		if n := len(fake.calls()); n != maxToolRounds {
			t.Fatalf("chamadas = %d, queria maxToolRounds (%d)", n, maxToolRounds)
		}
	})
	t.Run("com motivo", func(t *testing.T) {
		_, c := newDCOBFakeClaude(t, dcobMessage("tool_use", dcobToolUse("tu_humano", "chamar_humano", map[string]any{"motivo": "cliente irritado"})))
		out, err := c.Reply(context.Background(), dcobReplyInput(), &dcobToolbox{})
		if err != nil {
			t.Fatal(err)
		}
		if !out.Handoff || out.HandoffReason != "cliente irritado" {
			t.Fatalf("resposta = %+v, queria o motivo da IA", out)
		}
	})
}

func TestDCOBReplyServerErrorIsError(t *testing.T) {
	fake, c := newDCOBFakeClaude(t)
	fake.status = 500
	out, err := c.Reply(context.Background(), dcobReplyInput(), &dcobToolbox{})
	if err == nil || out.Text != "" {
		t.Fatalf("falha da IA: %+v err=%v, queria erro e nenhum texto", out, err)
	}
}
