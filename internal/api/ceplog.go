package api

import (
	"errors"

	"opdeals/internal/shipping"
)

// G878 (P1): dado de cliente não vai ao log. A linha de falha da cotação diz só a UF
// de destino e a categoria do erro, nunca o CEP nem o texto da transportadora.

// carrierErrCategory é a categoria do erro da transportadora: "cep_recusado" quando
// ela disse que o CEP não existe, "transportadora" para o resto.
func carrierErrCategory(err error) string {
	if errors.Is(err, shipping.ErrCEP) {
		return "cep_recusado"
	}
	return "transportadora"
}

// ufFromCEP devolve a UF de um CEP de 8 dígitos (shipping.UF, a mesma tabela da
// linha dos serviços em erro, G895).
func ufFromCEP(cep string) string {
	return shipping.UF(cep)
}
