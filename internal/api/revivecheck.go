package api

import (
	"context"
	"fmt"
	"time"

	"opdeals/internal/orders"
)

// G926, decisão do CEO (21/12): antes de passar o cancelado para Pago, o servidor pergunta
// ao Mercado Pago pelo pagamento N da trava 1, fora da transação, e passa a resposta pelo
// applyPayment, como o GET ?payment_id=N. A trava 1 confere depois o que ficou gravado:
// N devolvido no Mercado Pago, sem o aviso ter chegado, não vira Pago.
//
// Sem resposta, com erro ou com outro pagamento na resposta: 409, sem mudar nada. O log
// leva só o número do pagamento e o HTTP (o paymentError), nada de quem pagou.

// reviveCheckTimeout é o prazo da consulta ao Mercado Pago no clique em Pago.
const reviveCheckTimeout = 5 * time.Second

// reviveCheckFailed é a recusa quando não deu para conferir o pagamento nº N. Texto da
// Designer (G926): a #425 (reviveRefusal) só põe a maiúscula e o ponto.
func reviveCheckFailed(id int64) string {
	return fmt.Sprintf("não deu para conferir o pagamento nº %d no Mercado Pago agora. Nada mudou no pedido. Tente passar para Pago de novo em alguns minutos", id)
}

// checkParkedPayment consulta o Mercado Pago pelo pagamento da trava 1 do pedido id.
// checked é o pagamento conferido (0 quando não houve consulta: pedido que não está
// cancelado ou que a trava 1 já recusa, com o próprio motivo). bad é a recusa.
func (s *Server) checkParkedPayment(ctx context.Context, id string) (checked int64, bad string) {
	o, err := s.Checkout.Orders.Get(id)
	if err != nil || orders.EffectiveStatus(o, time.Now()) != orders.StatusCancelled {
		return 0, ""
	}
	p, why := parkedPayment(o)
	if why != "" {
		return 0, ""
	}
	n := p.PaymentID
	if s.Checkout.Gateway == nil {
		s.logCheckout("pedido #%d: Pago recusado, sem Mercado Pago para conferir o pagamento %d (G926)", o.Number, n)
		return 0, reviveCheckFailed(n)
	}
	cctx, cancel := context.WithTimeout(ctx, reviveCheckTimeout)
	defer cancel()
	pay, err := s.Checkout.Gateway.GetPayment(cctx, n)
	switch {
	case err != nil:
		s.logCheckout("pedido #%d: Pago recusado, consulta do pagamento %d falhou (G926): %v", o.Number, n, err)
		return 0, reviveCheckFailed(n)
	case pay.ID != n:
		s.logCheckout("pedido #%d: Pago recusado, a consulta do pagamento %d devolveu o pagamento %d (G926)", o.Number, n, pay.ID)
		return 0, reviveCheckFailed(n)
	case pay.ExternalReference != o.ID:
		s.logCheckout("pedido #%d: Pago recusado, o pagamento %d é de outro pedido no Mercado Pago (G926)", o.Number, n)
		return 0, reviveCheckFailed(n)
	}
	if err := s.applyPayment(ctx, pay); err != nil {
		s.logCheckout("pedido #%d: Pago recusado, gravar a consulta do pagamento %d falhou (G926): %v", o.Number, n, err)
		return 0, reviveCheckFailed(n)
	}
	return n, ""
}
