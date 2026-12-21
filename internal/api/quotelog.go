package api

import (
	"errors"
	"regexp"
	"strings"

	"opdeals/internal/shipping"
)

// G875 (lote 287, só log): 1 linha por cotação de frete (/api/frete do site, que chega
// aqui como POST /api/shipping/quote). Diz a UF de destino, se é cotação de retirada,
// a categoria do erro e os nomes das opções devolvidas. Nunca o CEP, o IP, o carrinho,
// a conta nem o texto do erro (que pode trazer o CEP). A resposta da rota não muda.

// Categorias da linha. Cada saída do handler tem a sua.
const (
	quoteOK          = "-"                  // cotação com opção de entrega pelo correio
	quoteNoDelivery  = "sem_entrega"        // a transportadora respondeu sem opção para o CEP
	quoteCEPRefused  = "cep_recusado"       // a transportadora disse que o CEP não existe
	quoteCarrierDown = "transportadora"     // a transportadora não respondeu ou deu erro
	quoteCarrierOff  = "frete_desligado"    // servidor sem cotação configurada
	quotePickupOnly  = "-"                  // sem CEP: só retirada e juntar, sem erro
	quoteBadBody     = "pedido_invalido"    // 400: corpo que não é JSON
	quoteBadCEP      = "cep_invalido"       // 400: CEP sem 8 dígitos
	quoteBadPayment  = "pagamento_invalido" // 400: forma de pagamento
	quoteBadLines    = "itens_invalidos"    // 400: item ou valor que não confere
	quoteOutOfStock  = "sem_estoque"        // 409: nenhum item com estoque
	quoteInternal    = "interno"            // 500: catálogo não carregou
)

type quoteLog struct {
	uf       string
	pickup   string
	category string
	options  []shipping.Service
}

func (q quoteLog) line() string {
	names := make([]string, 0, len(q.options))
	for _, o := range q.options {
		names = append(names, optionName(o))
	}
	opts := "-"
	if len(names) > 0 {
		opts = strings.Join(names, " | ")
	}
	return "cotação: uf=" + q.uf + " retirada=" + q.pickup + " erro=" + q.category + " opções=" + opts
}

// quoteCategory é a categoria de uma cotação que chegou até a transportadora.
func (s *Server) quoteCategory(cep string, services []shipping.Service, carrierErr error) string {
	switch {
	case cep == "":
		return quotePickupOnly
	case s.Checkout.Quoter == nil || s.Checkout.FromCEP == "":
		return quoteCarrierOff
	case errors.Is(carrierErr, shipping.ErrCEP):
		return quoteCEPRefused
	case carrierErr != nil:
		return quoteCarrierDown
	}
	for _, o := range services {
		if o.ID >= 0 {
			return quoteOK
		}
	}
	return quoteNoDelivery
}

// longDigits apaga do nome da opção qualquer sequência de 5 dígitos ou mais (um CEP
// que a transportadora ponha no nome, por exemplo).
var longDigits = regexp.MustCompile(`\d{5}-?\d{3}|\d{5,}`)

// optionName é "Correios SEDEX", "Retirar em mãos", sem espaço sobrando e sem "|".
func optionName(o shipping.Service) string {
	name := o.Name
	if o.ID >= 0 {
		name = o.Company + " " + o.Name
	}
	name = strings.ReplaceAll(longDigits.ReplaceAllString(name, "…"), "|", "/")
	if name = strings.Join(strings.Fields(name), " "); name == "" {
		return "?"
	}
	return name
}

func yesNo(v bool) string {
	if v {
		return "sim"
	}
	return "não"
}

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

// ufFromCEP devolve a UF de um CEP de 8 dígitos: "-" sem CEP ou com tamanho errado,
// "invalido" abaixo de 01000 e "desconhecida" fora das faixas.
func ufFromCEP(cep string) string {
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
