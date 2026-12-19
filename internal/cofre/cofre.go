// Package cofre é o "Guarda na Collecta" (lote 258): o cliente logado compra cartas
// avulsas e selados, paga sem frete agora, e os itens ficam guardados na loja até ele
// pedir o envio de tudo junto.
//
// Todos os números do cofre ficam aqui, em Default, e em nenhum outro lugar (nem em
// variável de ambiente). Ligar o cofre e preencher as respostas do Jairo é um commit
// pequeno neste arquivo, com o diff ao CEO.
package cofre

import (
	"slices"
	"time"

	"opdeals/internal/orders"
)

// Config é o cofre inteiro. Desligado, o checkout fica como sempre; os pedidos já
// guardados continuam aparecendo para o cliente e no painel, e o envio deles funciona.
type Config struct {
	// Enabled mostra a opção "Guardar no meu cofre" no checkout.
	Enabled bool
	// KeepDays é o prazo da guarda, contado do pagamento.
	KeepDays int
	// WarnDays são os dias de guarda em que /conta/cofre e o painel mostram o aviso do
	// prazo. Só na tela: nenhum aviso vai ao cliente por WhatsApp ou e-mail.
	WarnDays []int
	// MinOrderBRL é o valor mínimo dos itens no Pix para o pedido poder ir ao cofre. 0:
	// sem mínimo. GET /api/storefront/cofre manda este valor ao site, junto com Kinds.
	MinOrderBRL float64
	// Sealed deixa selado entrar no cofre, ao lado das cartas avulsas. O frete do envio é
	// cotado com o pacote real (envelope ou caixa), como no checkout.
	Sealed bool
}

// Default é a configuração em uso, com as decisões do Jairo de 18/12 (pelo CEO): 60
// dias, avisos em 45 e 55 só na tela, avulsa e selado, sem mínimo. O local de guarda é
// texto livre do painel, por cliente, sem valor padrão. Desligado até o diff ir ao CEO
// com o QA aprovado.
var Default = Config{
	Enabled:     false,
	KeepDays:    60,
	WarnDays:    []int{45, 55},
	MinOrderBRL: 0,
	Sealed:      true,
}

// Kinds são os tipos de item que cabem no cofre, como a linha do pedido e o carrinho do
// site os trazem: "single" (carta avulsa, graduada também) e, com Sealed, "sealed" (o kit
// tem o tipo do produto base, então kit de selado é "sealed"). Acessório não entra.
// GET /api/storefront/cofre manda esta lista ao site, para a regra ficar só aqui.
func (c Config) Kinds() []string {
	kinds := []string{"single"}
	if c.Sealed {
		kinds = append(kinds, "sealed")
	}
	return kinds
}

// Fits diz se a linha pode ir ao cofre: o tipo dela está em Kinds. Linha sem tipo
// (pedido antigo) é carta avulsa.
func (c Config) Fits(l orders.Line) bool {
	kind := l.Kind
	if kind == "" {
		kind = "single"
	}
	return slices.Contains(c.Kinds(), kind)
}

// Offer diz se o checkout mostra a opção do cofre para estas linhas: cofre ligado,
// cliente logado, todas as linhas cabendo e o valor no Pix a partir do mínimo.
func (c Config) Offer(userID string, lines []orders.Line, pixBRL float64) bool {
	if !c.Enabled || userID == "" || len(lines) == 0 {
		return false
	}
	for _, l := range lines {
		if !c.Fits(l) {
			return false
		}
	}
	return c.MinOrderBRL <= 0 || pixBRL >= c.MinOrderBRL
}

// Until é a data limite de um pedido pago em paidAt.
func (c Config) Until(paidAt time.Time) time.Time {
	if c.KeepDays <= 0 {
		return time.Time{}
	}
	return paidAt.AddDate(0, 0, c.KeepDays)
}

// DaysKept são os dias inteiros desde o pagamento.
func DaysKept(paidAt, now time.Time) int {
	if paidAt.IsZero() || now.Before(paidAt) {
		return 0
	}
	return int(now.Sub(paidAt) / (24 * time.Hour))
}

// Overdue diz se a data limite já passou.
func Overdue(until, now time.Time) bool {
	return !until.IsZero() && now.After(until)
}

// Warning é o maior dia de aviso já alcançado (45, 55…), ou 0 sem aviso.
func (c Config) Warning(paidAt, now time.Time) int {
	days := DaysKept(paidAt, now)
	warn := 0
	for _, d := range c.WarnDays {
		if d > 0 && days >= d && d > warn {
			warn = d
		}
	}
	return warn
}
