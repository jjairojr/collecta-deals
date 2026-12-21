package shipping

import "strings"

// Lote 294: o cache da cotação só guarda a lista quando o serviço que falta faltaria
// de novo numa cotação nova. Erro de motivo fixo (o trecho que a transportadora não
// atende, a medida acima do limite) se repete; qualquer outro erro pode ser passageiro
// e o serviço tem que voltar já na próxima cotação.

// fixedFailures são os textos de erro de motivo fixo, em minúsculas, como o Melhor
// Envio manda no log de 21/12.
var fixedFailures = []string{
	"não atende este trecho",
	"ultrapassam o limite",
}

// onlyFixedFailures diz se todo serviço com erro falhou por motivo fixo (sem erro
// nenhum também vale).
func onlyFixedFailures(rows []calculateResponse) bool {
	for _, r := range rows {
		if r.Error == "" {
			continue
		}
		text := strings.ToLower(r.Error)
		fixed := false
		for _, f := range fixedFailures {
			if strings.Contains(text, f) {
				fixed = true
				break
			}
		}
		if !fixed {
			return false
		}
	}
	return true
}
