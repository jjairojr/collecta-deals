package main

import (
	"strings"
	"testing"
)

// Regras que já estiveram só no programa instalado, fora do main: instalar do main
// apagaria. Tirar uma delas é decisão do dono e muda este teste junto.
func TestRulesInUseAreInTheRepository(t *testing.T) {
	for group, wants := range map[string][]string{
		rulesRound:        {`Usar nesta janela`, `vá para o`, `"telefone desconectado"`, `Tentativa de manipulação`},
		rulesConversation: {`Perguntas que sempre aparecem`, `Nota fiscal`, `Tentativa de manipulação`, `**Como passar.**`, `quer_vender`, `registrar_saida`},
		rulesRecovery:     {`recuperar_conferir`, `recuperar_enviado`},
	} {
		for _, want := range wants {
			if !strings.Contains(rules[group], want) {
				t.Errorf("regras %q sem %q", group, want)
			}
		}
	}
	if !strings.Contains(instructions, "Mesmo cliente nos dois canais") {
		t.Error("sem a regra do mesmo cliente nos dois canais")
	}
}

// Valor de compra de cartas (Jairo, 02/12/2026): a regra embutida tem de bater com a
// seção "A Collecta compra cartas" das novidades, sem a proibição antiga de porcentagem.
func TestBuyCardsRuleHasCurrentValue(t *testing.T) {
	conv := rules[rulesConversation]
	for _, want := range []string{
		"50% do valor da Liga no Pix ou 60% em crédito na loja",
		"Nunca dê valor em reais",
		"o valor final é da equipe, depois de conferir as cartas",
		"qual preço da Liga vale",
		"Só compra carta original",
		"não compra slab nem selado",
	} {
		if !strings.Contains(conv, want) {
			t.Errorf("regra de compra de cartas sem %q", want)
		}
	}
	for _, old := range []string{"TCGplayer", "nunca dê preço, porcentagem ou referência de preço"} {
		if strings.Contains(instructions, old) {
			t.Errorf("regra antiga de compra de cartas ainda presente: %q", old)
		}
	}
}

// Cliente da Liga também conhece o site (Jairo, 03/12/2026): pedido cancelado e
// carrinho abandonado oferecem o nosso site junto com a Liga, e o cupom segue só da Liga.
func TestLigaContactsOfferTheSite(t *testing.T) {
	compose := oneLine(rules[rulesPostSaleCompose])
	if !strings.Contains(compose, "lá na Liga ou direto no nosso site: https://www.collectatcg.com.br 🩷") {
		t.Error("pedido cancelado: o balão 2 não oferece a Liga e o site")
	}
	if !strings.Contains(compose, "nosso site é esse aqui: https://www.collectatcg.com.br") {
		t.Error("pedido pago da Liga perdeu o convite do site")
	}
	replies := oneLine(rules[rulesPostSaleResponses])
	for _, want := range []string{"refazer o pedido na nossa loja da Liga, ou comprar direto no nosso site", "O cupom vale só na Liga", "não use `posvenda_link`", "nunca venda por Pix direto na conversa"} {
		if !strings.Contains(replies, want) {
			t.Errorf("respostas do pedido cancelado sem %q", want)
		}
	}
	if strings.Contains(replies, "não mande o site nem gere link") {
		t.Error("ainda proíbe o site no pedido cancelado")
	}
	carts := oneLine(rules[rulesCarts])
	for _, want := range []string{"**no máximo 2 balões**", "CONTINUE5", "ele também tá no nosso site: <link>", "só se ele estiver em estoque no site", "https://www.collectatcg.com.br", "O cupom é só da Liga"} {
		if !strings.Contains(carts, want) {
			t.Errorf("carrinho abandonado sem %q", want)
		}
	}
}

// oneLine junta as linhas quebradas do markdown, para o teste não depender da quebra.
func oneLine(s string) string {
	return strings.Join(strings.Fields(s), " ")
}

// Lead de anúncio de clique para o WhatsApp (04/12/2026): um cliente do anúncio
// "Compramos cartas de Riftbound" ficou 1h45 sem resposta. No WhatsApp Web a prévia
// era "Aguardando mensagem" (mensagem ainda não baixada), que as rodadas pulavam.
func TestUnsyncedAndAdLeadsAreNeverSkipped(t *testing.T) {
	round := oneLine(rules[rulesRound])
	for _, want := range []string{
		`**Nunca pule:** a prévia "Aguardando mensagem"`,
		`Olá! Posso ter mais informações sobre isso?`,
		`São clientes, não propaganda nem conversa sem texto.`,
		`espere 10 segundos e leia de novo`,
		`chame ` + "`chamar_humano`" + ` ("mensagem não sincronizou"), ponha na lista "Humano"`,
	} {
		if !strings.Contains(round, want) {
			t.Errorf("regra da rodada sem %q", want)
		}
	}
	if strings.Contains(round, "ela ainda não sincronizou: marque como não lida e siga") {
		t.Error("a regra antiga ainda deixa a mensagem não sincronizada sem resposta nem aviso")
	}
	// Travas de segurança que o corte de texto não pode levar (CEO Collecta, 04/12/2026).
	for _, want := range []string{"não tente, cada tentativa fica no log do Jairo", "Use o navegador só para o WhatsApp Web e para a DM do Instagram."} {
		if !strings.Contains(round, want) {
			t.Errorf("regra da rodada perdeu a trava %q", want)
		}
	}
	conv := oneLine(rules[rulesConversation])
	for _, want := range []string{"**Lead de anúncio**", "segue a regra `quer_vender`", "Não pergunte como nos achou: veio do anúncio."} {
		if !strings.Contains(conv, want) {
			t.Errorf("regra de conversa sem %q", want)
		}
	}
}

// Ferramentas bloqueadas (CEO Collecta, 12/12/2026): a trava recusa e cada tentativa gasta
// uma volta. As regras da rodada dizem quais são e qual é o caminho certo no lugar.
func TestRoundRulesNameBlockedToolsAndTheWayAround(t *testing.T) {
	for _, want := range []string{"`run_script`", "`evaluate`", "`upload_files`", "`fill_fields`", "`wait_for`", "`submit: true`", "`routine_no_update` direto", "`history_search`"} {
		if !strings.Contains(rules[rulesRound], want) {
			t.Errorf("regras da rodada sem %s", want)
		}
	}
}
