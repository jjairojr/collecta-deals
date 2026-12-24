package shipping

import "testing"

func TestOnlyFixedFailures(t *testing.T) {
	ok := calculateResponse{ID: 2}
	pac := calculateResponse{ID: 1, Error: "Transportadora não atende este trecho."}
	mini := calculateResponse{ID: 17, Error: "Dimensões do objeto ultrapassam o limite da transportadora."}
	down := calculateResponse{ID: 2, Error: "Serviço indisponível no momento"}
	for name, c := range map[string]struct {
		rows []calculateResponse
		want bool
	}{
		"sem erro":          {[]calculateResponse{ok}, true},
		"lista vazia":       {nil, true},
		"só trecho":         {[]calculateResponse{pac, ok}, true},
		"trecho e medida":   {[]calculateResponse{pac, mini, ok}, true},
		"passageiro":        {[]calculateResponse{down}, false},
		"fixo e passageiro": {[]calculateResponse{pac, mini, down}, false},
		"maiúsculas":        {[]calculateResponse{{ID: 1, Error: "TRANSPORTADORA NÃO ATENDE ESTE TRECHO"}}, true},
	} {
		if got := onlyFixedFailures(c.rows); got != c.want {
			t.Errorf("%s: %v, quer %v", name, got, c.want)
		}
	}
}
