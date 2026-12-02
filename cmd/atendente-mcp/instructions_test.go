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
