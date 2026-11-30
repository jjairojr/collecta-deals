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
