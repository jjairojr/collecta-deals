package campaign

import (
	"regexp"
	"strings"

	"opdeals/internal/postsale"
)

var (
	nonWord = regexp.MustCompile(`[^a-z ]+`)
	spaces  = regexp.MustCompile(` +`)

	// A mensagem inteira é o pedido.
	leaveWhole = map[string]bool{
		"sair": true, "parar": true, "pare": true, "stop": true, "cancelar": true, "descadastrar": true,
		"remover": true, "quero sair": true, "sair da lista": true, "parar de receber": true,
	}
	// Frase clara dentro de uma mensagem maior.
	leavePhrase = regexp.MustCompile(`\b(nao (quero|desejo|gostaria de) (mais )?receber|(me )?(tira|tire|remove|remova|retira|retire)( me)? (da|dessa|desta) lista|para(r)? de (me )?(mandar|enviar)|pare de (me )?(mandar|enviar)|nao (me )?(mande|mandem|envie|enviem) mais|quero sair da lista|me descadastr\w+)\b`)
)

// IsLeave diz se o texto é um pedido claro para sair. "Vou sair agora" e "quero
// cancelar o pedido" não são.
func IsLeave(text string) bool {
	t := strings.TrimSpace(spaces.ReplaceAllString(nonWord.ReplaceAllString(postsale.Fold(text), " "), " "))
	t = strings.TrimSpace(strings.TrimSuffix(strings.TrimSuffix(t, " por favor"), " pfv"))
	return leaveWhole[t] || leavePhrase.MatchString(t)
}

// Aceite na conversa: só vale uma resposta curta que é um sim.
var yesWhole = map[string]bool{
	"sim": true, "quero": true, "sim quero": true, "quero sim": true, "pode": true, "pode sim": true, "sim pode": true,
	"aceito": true, "sim aceito": true, "pode mandar": true, "sim pode mandar": true, "claro": true, "claro que sim": true,
	"com certeza": true,
}

// IsClearYes diz se a resposta à pergunta do aceite é um sim sem dúvida.
func IsClearYes(text string) bool {
	t := strings.TrimSpace(spaces.ReplaceAllString(nonWord.ReplaceAllString(postsale.Fold(text), " "), " "))
	return yesWhole[t] && !strings.Contains(text, "?")
}
