package trades

import (
	"strings"
	"unicode"
)

// G1013: o código de barras (GTIN) de selado e acessório. A mesma conta do
// painel (web/src/gtin.ts): EAN-13, UPC-12 e EAN-8, com espaço, hífen ou ponto
// entre os números. GTIN-14 (caixa de atacado) não entra. Nada obriga a
// preencher: vazio é um estado válido.

// GTINKind diz o que o texto digitado é.
type GTINKind int

const (
	GTINEmpty  GTINKind = iota // nada digitado
	GTINOK                     // 8, 12 ou 13 números e o último confere
	GTINShort                  // 1 a 7 ou 9 a 11 números
	GTINLong                   // 14 números ou mais
	GTINLetter                 // sobrou algo que não é número
	GTINWrong                  // 8, 12 ou 13 números e o último não confere
)

// GTINReading é a leitura de um código digitado.
type GTINReading struct {
	Kind GTINKind
	// Value são só os números, sem espaço, hífen nem ponto.
	Value string
	// Format é EAN-13, UPC-12 ou EAN-8 quando o tamanho é um desses.
	Format string
	// Internal: começa com 2, código interno de loja. Grava, mas não vai ao Google.
	Internal bool
	// Letter é o primeiro caractere que não é número.
	Letter string
	// Digits é quantos números foram digitados.
	Digits int
}

var gtinFormats = map[int]string{8: "EAN-8", 12: "UPC-12", 13: "EAN-13"}

// GTINCheckDigit é o dígito verificador GS1: da direita para a esquerda, pesos
// 3, 1, 3, 1… sobre os números sem o último. O dígito é o que falta para a
// próxima dezena.
func GTINCheckDigit(body string) int {
	sum := 0
	for i := 0; i < len(body); i++ {
		d := int(body[len(body)-1-i] - '0')
		if i%2 == 0 {
			sum += d * 3
		} else {
			sum += d
		}
	}
	return (10 - sum%10) % 10
}

// ReadGTIN lê o código como o painel lê.
func ReadGTIN(text string) GTINReading {
	t := strings.Map(func(r rune) rune {
		if r == '.' || r == '-' || unicode.IsSpace(r) {
			return -1
		}
		return r
	}, text)
	if t == "" {
		return GTINReading{Kind: GTINEmpty}
	}
	for _, r := range t {
		if r < '0' || r > '9' {
			return GTINReading{Kind: GTINLetter, Letter: string(r)}
		}
	}
	n := len(t)
	format, ok := gtinFormats[n]
	switch {
	case n >= 14:
		return GTINReading{Kind: GTINLong, Digits: n}
	case !ok:
		return GTINReading{Kind: GTINShort, Digits: n}
	}
	r := GTINReading{Value: t, Format: format, Digits: n}
	if GTINCheckDigit(t[:n-1]) != int(t[n-1]-'0') {
		r.Kind = GTINWrong
		return r
	}
	r.Kind = GTINOK
	r.Internal = t[0] == '2'
	return r
}

// CleanGTIN é o que se grava: os números de um código que confere, ou vazio.
// Qualquer outra coisa não é gravada.
func CleanGTIN(text string) (string, bool) {
	r := ReadGTIN(text)
	switch r.Kind {
	case GTINOK:
		return r.Value, true
	case GTINEmpty:
		return "", true
	}
	return "", false
}
