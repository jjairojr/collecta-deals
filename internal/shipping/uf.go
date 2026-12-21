package shipping

// G878 e G895: o log de frete diz só a UF de destino, nunca o CEP.

// cepUF são as faixas dos Correios pelos 5 primeiros dígitos do CEP.
var cepUF = []struct {
	from, to int
	uf       string
}{
	{1000, 19999, "SP"}, {20000, 28999, "RJ"}, {29000, 29999, "ES"}, {30000, 39999, "MG"},
	{40000, 48999, "BA"}, {49000, 49999, "SE"}, {50000, 56999, "PE"}, {57000, 57999, "AL"},
	{58000, 58999, "PB"}, {59000, 59999, "RN"}, {60000, 63999, "CE"}, {64000, 64999, "PI"},
	{65000, 65999, "MA"}, {66000, 68899, "PA"}, {68900, 68999, "AP"}, {69000, 69299, "AM"},
	{69300, 69399, "RR"}, {69400, 69899, "AM"}, {69900, 69999, "AC"}, {70000, 72799, "DF"},
	{72800, 72999, "GO"}, {73000, 73699, "DF"}, {73700, 76799, "GO"}, {76800, 76999, "RO"},
	{77000, 77999, "TO"}, {78000, 78899, "MT"}, {79000, 79999, "MS"}, {80000, 87999, "PR"},
	{88000, 89999, "SC"}, {90000, 99999, "RS"},
}

// UF devolve a UF de um CEP de 8 dígitos: "-" sem CEP ou com tamanho errado,
// "invalido" abaixo de 01000 e "desconhecida" fora das faixas.
func UF(cep string) string {
	if len(cep) != 8 {
		return "-"
	}
	n := 0
	for _, c := range cep[:5] {
		if c < '0' || c > '9' {
			return "-"
		}
		n = n*10 + int(c-'0')
	}
	if n < 1000 {
		return "invalido"
	}
	for _, r := range cepUF {
		if n >= r.from && n <= r.to {
			return r.uf
		}
	}
	return "desconhecida"
}
