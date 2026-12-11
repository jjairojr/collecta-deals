package api

import (
	"context"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// Um pedido só tem um envio de cartão que ainda pode cobrar (orders.MP.SiteCardOpen). Ele
// se fecha com a certeza de que não cobrou: recusa do Mercado Pago, aqui ou na consulta
// feita antes do envio seguinte, ou cardOpenHold sem nenhum pagamento do pedido.

const (
	// cardOpenHold passa do cardTimeout com folga para a busca do Mercado Pago, que pode
	// demorar a mostrar um pagamento recém-criado: "não achei" antes disso não prova nada.
	cardOpenHold = 15 * time.Minute
	// cardCheckTimeout, somado ao tempo da cobrança, cabe no cardTimeout.
	cardCheckTimeout = 8 * time.Second
)

// refusedPayment diz se o pagamento terminou sem cobrar. Pendente, em análise e qualquer
// situação nova contam como envio em aberto.
func refusedPayment(status string) bool {
	return status == "rejected" || status == "cancelled"
}

// cardCheck é o que o Mercado Pago sabe do pedido antes de um envio novo.
type cardCheck struct {
	asked time.Time
	// searched é falso quando a busca falhou: não achar nada não quer dizer nada.
	searched bool
	paid     bool
	open     bool
	// refused é a chave do envio em aberto, quando ele foi recusado.
	refused string
}

func (c cardCheck) blocks(open *orders.SiteCardSend) bool {
	if c.open {
		return true
	}
	if open == nil || open.Key == c.refused {
		return false
	}
	return !c.searched || c.asked.Sub(open.At) < cardOpenHold
}

// checkCard procura os pagamentos do pedido, feitos aqui ou na página do Mercado Pago, e
// aplica o que achou aprovado.
func (s *Server) checkCard(ctx context.Context, o orders.Order) cardCheck {
	ctx, cancel := context.WithTimeout(ctx, cardCheckTimeout)
	defer cancel()
	check := cardCheck{asked: time.Now()}
	// known são os pagamentos do pedido: os já avisados e os da busca.
	known := map[int64]string{}
	for _, a := range o.MP.Attempts {
		known[a.PaymentID] = a.Status
	}
	found, err := s.Checkout.Gateway.PaymentsByReference(ctx, o.ID)
	if err != nil {
		s.logCheckout("cartão no site pedido #%d: consulta antes de cobrar: %v", o.Number, err)
	} else {
		check.searched = true
	}
	for _, p := range found {
		known[p.ID] = p.Status
	}
	open := o.MP.SiteCardOpen
	for id, status := range known {
		if refusedPayment(status) && open == nil {
			continue
		}
		pay, err := s.Checkout.Gateway.GetPayment(ctx, id)
		if err != nil {
			s.logCheckout("cartão no site pedido #%d: consulta do pagamento %d: %v", o.Number, id, err)
			check.open = check.open || !refusedPayment(status)
			continue
		}
		if pay.ExternalReference != o.ID {
			continue
		}
		refused := refusedPayment(pay.Status)
		mine := open != nil && (pay.SiteKey == open.Key || pay.ID == open.PaymentID)
		if pay.Status == "approved" || (refused && mine) {
			if err := s.applyPayment(ctx, pay); err != nil {
				s.logCheckout("cartão no site pagamento %d: %v", pay.ID, err)
			}
		}
		switch {
		case pay.Status == "approved":
			check.paid = true
		case !refused:
			check.open = true
		case mine:
			check.refused = open.Key
		}
	}
	return check
}

// notTheOpenSend diz se pay é outro pagamento que não o do envio do site em aberto.
func notTheOpenSend(pay mercadopago.Payment, open *orders.SiteCardSend) bool {
	if open == nil {
		return false
	}
	return (open.Key == "" || pay.SiteKey != open.Key) && (open.PaymentID == 0 || pay.ID != open.PaymentID)
}

// closeCard fecha o envio key, que com certeza não cobrou.
func (s *Server) closeCard(orderID, key string) {
	s.changeOpenCard(orderID, key, func(mp *orders.MP) { mp.SiteCardOpen = nil })
}

// keepCardPayment liga o envio key ao pagamento que o Mercado Pago ainda vai resolver.
func (s *Server) keepCardPayment(orderID, key string, paymentID int64) {
	s.changeOpenCard(orderID, key, func(mp *orders.MP) { mp.SiteCardOpen.PaymentID = paymentID })
}

// changeOpenCard só mexe se o envio em aberto ainda é key. Se não gravar, o envio segue em
// aberto e a consulta do próximo resolve.
func (s *Server) changeOpenCard(orderID, key string, change func(*orders.MP)) {
	_, err := s.Checkout.Orders.Transact(orderID, func(o *orders.Order) error {
		if open := o.MP.SiteCardOpen; open != nil && open.Key == key {
			change(&o.MP)
		}
		return nil
	})
	if err != nil {
		s.logCheckout("cartão no site pedido %s: envio em aberto: %v", orderID, err)
	}
}
