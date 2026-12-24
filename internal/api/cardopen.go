package api

import (
	"context"
	"errors"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// Um pedido só tem um envio de cartão que ainda pode cobrar (orders.MP.SiteCardOpen). Ele
// se fecha com a certeza de que não cobrou: recusa do Mercado Pago, na resposta, no aviso ou
// numa consulta, ou cardOpenHold sem nenhum pagamento do pedido. O servidor consulta antes
// do envio seguinte e também sozinho (checkOpenCard), até três dias depois do envio.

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

// unpaid são as situações em que a página ainda pode oferecer pagar ou refazer o pedido.
func unpaid(status orders.Status) bool {
	switch status {
	case orders.StatusPending, orders.StatusFailed, orders.StatusExpired, orders.StatusCancelled:
		return true
	}
	return false
}

// fromSend diz se o pagamento é do envio em aberto.
func fromSend(pay mercadopago.Payment, open *orders.SiteCardSend) bool {
	return open != nil && (pay.SiteKey == open.Key || pay.ID == open.PaymentID)
}

// openCardDue diz se está na hora de consultar o envio em aberto. A primeira vez é depois
// do cardTimeout; as outras se espaçam com a idade do envio.
func openCardDue(o orders.Order, now time.Time) bool {
	open := o.MP.SiteCardOpen
	if open == nil || !unpaid(orders.EffectiveStatus(o, now)) {
		return false
	}
	// Aprovado e o pedido não ficou pago (valor diferente): já está anotado, é com a loja.
	if o.MP.Status == "approved" {
		return false
	}
	age := now.Sub(open.At)
	if age < cardTimeout || age > paymentCheckMaxAge {
		return false
	}
	return open.CheckedAt.IsZero() || now.Sub(open.CheckedAt) >= max(time.Minute, open.CheckedAt.Sub(open.At)/4)
}

// checkOpenCard consulta o envio em aberto sem esperar outro envio: aplica o aprovado, como
// o aviso do Mercado Pago faria, e fecha o que com certeza não cobrou.
func (s *Server) checkOpenCard(ctx context.Context, o orders.Order) error {
	check := s.checkCard(ctx, o)
	s.changeOpenCard(o.ID, o.MP.SiteCardOpen.Key, func(mp *orders.MP) {
		if check.blocks(mp.SiteCardOpen) {
			mp.SiteCardOpen.CheckedAt = check.asked
		} else {
			mp.SiteCardOpen = nil
		}
	})
	if !check.searched {
		return errors.New("a busca falhou")
	}
	return nil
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
	if c.open || c.paid {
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
		mine := fromSend(pay, open)
		if pay.Status == "approved" || mine {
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
		s.logCheckout("cartão no site pedido %s: envio em aberto: %v", s.orderTag(orderID), err)
	}
}
