package shipping

import (
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"
)

// G810 (lote 259, só log): quando a cotação volta com serviços em erro, 1 linha diz
// quantos falharam e o texto do erro de cada um. Sem CEP, sem endereço, sem pacote.
// A cotação não muda: o serviço em erro continua fora, como antes.

// logf é o destino da linha; os testes trocam.
var logf = fmt.Printf

// failureTextMax é o teto de cada texto de erro na linha.
const failureTextMax = 120

// digitRun apaga CEP (com ou sem traço) e qualquer sequência de 5 dígitos ou mais
// que a transportadora ponha no texto.
var digitRun = regexp.MustCompile(`\d{5}-?\d{3}|\d{5,}`)

func cleanFailure(text string) string {
	text = strings.Join(strings.Fields(digitRun.ReplaceAllString(text, "…")), " ")
	if utf8.RuneCountInString(text) <= failureTextMax {
		return text
	}
	return string([]rune(text)[:failureTextMax]) + "…"
}

// quoteFailures é a linha dos serviços em erro, ou "" quando nenhum falhou. G895:
// começa pela UF de destino, como a linha de falha inteira (orders.go); o CEP não.
func quoteFailures(toCEP string, rows []calculateResponse) string {
	var failed []string
	for _, r := range rows {
		if r.Error == "" {
			continue
		}
		name := strings.TrimSpace(strings.TrimSpace(r.Company.Name) + " " + strings.TrimSpace(r.Name))
		if name == "" {
			name = fmt.Sprintf("serviço %d", r.ID)
		}
		failed = append(failed, cleanFailure(name)+": "+cleanFailure(r.Error))
	}
	if len(failed) == 0 {
		return ""
	}
	return fmt.Sprintf("uf=%s: %d de %d serviços com erro: %s", UF(toCEP), len(failed), len(rows), strings.Join(failed, "; "))
}

func logQuoteFailures(toCEP string, rows []calculateResponse) {
	if line := quoteFailures(toCEP, rows); line != "" {
		logf("[CHECKOUT] frete %s\n", line)
	}
}
