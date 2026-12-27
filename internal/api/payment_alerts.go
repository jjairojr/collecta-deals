package api

import (
	"fmt"
	"strings"

	"opdeals/internal/orders"
)

// stockPendingAlertTries é a tentativa da baixa no estoque que avisa a loja (G1296). As
// tentativas vêm a cada minuto nos primeiros minutos (stockPendingDue), mais os reenvios
// do Mercado Pago: a 5ª chega em uns 5 minutos. Até lá, um disco que voltou já resolveu
// sozinho; depois disso, alguém precisa olhar. Só a 5ª avisa, e não a 6ª nem a 7ª.
const stockPendingAlertTries = 5

func duplicateNote(paymentID int64) string {
	return fmt.Sprintf("pagamento duplicado %d", paymentID)
}

// noteOnce grava a nota só se ela ainda não está no pedido e diz se gravou. É o que deixa
// o alerta sair uma vez só quando o Mercado Pago reenvia o aviso. "pagamento duplicado 12"
// não conta como escrita quando só há "pagamento duplicado 123".
func noteOnce(o *orders.Order, note string) bool {
	for rest := o.Notes; ; {
		i := strings.Index(rest, note)
		if i < 0 {
			break
		}
		rest = rest[i+len(note):]
		if rest == "" || rest[0] < '0' || rest[0] > '9' {
			return false
		}
	}
	o.Notes = appendNote(o.Notes, note)
	return true
}

// alertPayment põe a mesma linha no log e no ntfy da loja. Só número do pedido, do
// pagamento e situação: nada de nome, CPF, e-mail, telefone ou valor.
func (s *Server) alertPayment(title, format string, args ...any) {
	msg := fmt.Sprintf(format, args...)
	s.logCheckout("alerta: %s. %s", title, msg)
	s.notify(title, msg)
}

// shortRef corta a referência que veio do Mercado Pago: ela é texto de fora e vai para o log.
func shortRef(ref string) string {
	if r := []rune(ref); len(r) > 40 {
		return string(r[:40]) + "…"
	}
	return ref
}

// alertStatusWord diz a situação do pedido em palavras para o alerta da loja.
func alertStatusWord(o orders.Order) string {
	if o.StockPending != nil {
		return "já pago, esperando a baixa no estoque"
	}
	switch o.Status {
	case orders.StatusPaid:
		return "já pago"
	case orders.StatusShipped:
		return "já enviado"
	case orders.StatusDelivered:
		return "já entregue"
	case orders.StatusVault:
		return "já pago, no cofre"
	case orders.StatusOversold:
		return "pago e em conferência do estoque"
	case orders.StatusRefunded:
		return "já estornado"
	}
	return "já fechado (" + string(o.Status) + ")"
}
