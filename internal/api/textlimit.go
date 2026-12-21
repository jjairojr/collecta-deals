package api

import "unicode/utf8"

// MaxTextLen é o tamanho máximo, em letras, dos campos de texto livre do pedido: nome,
// e-mail, rua, número, complemento, bairro e cidade (G916). Vale só para criar o
// pedido; o pedido antigo com campo maior continua abrindo e listando.
const MaxTextLen = 200

// tooLong devolve msg quando v, já limpo, passa de MaxTextLen letras. O erro é um
// por campo: o site traduz cada um (storefront/lib/checkout.ts, ORDER_ERRORS).
func tooLong(v, msg string) string {
	if utf8.RuneCountInString(v) > MaxTextLen {
		return msg
	}
	return ""
}
