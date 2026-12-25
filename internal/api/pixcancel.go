package api

import (
	"context"
	"fmt"
	"slices"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// pixCancelTimeout é o tempo total para achar e cancelar o Pix de um pedido cancelado.
const pixCancelTimeout = 10 * time.Second

// cancelPix encerra no Mercado Pago o Pix gerado e não pago de um pedido que o lote 117
// cancelou, para o QR parar de valer na hora (lote 120). Uma tentativa só: se falhar, o
// pedido continua cancelado, com a nota e o log. Só mexe em pagamento Pix pendente desse
// pedido; nunca em pagamento aprovado, cartão ou pedido que voltou a ser pago.
func (s *Server) cancelPix(ctx context.Context, o orders.Order) {
	gw, ok := s.Checkout.Gateway.(mercadopago.PaymentCanceler)
	if !ok {
		return
	}
	cctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), pixCancelTimeout)
	defer cancel()
	ids, err := s.pendingPayments(cctx, o)
	if err != nil {
		// Segue com os pagamentos que o Mercado Pago já tinha avisado.
		s.notePix(o, fmt.Sprintf("Pix não conferido no Mercado Pago (%v): um QR pode ainda valer até o prazo do pedido", err))
	}
	for _, id := range ids {
		pay, err := s.Checkout.Gateway.GetPayment(cctx, id)
		if err != nil {
			s.notePix(o, fmt.Sprintf("pagamento %d não conferido no Mercado Pago: se for Pix, o QR pode ainda valer até o prazo do pedido", id))
			continue
		}
		if pay.ExternalReference != o.ID || !isPendingPix(pay) {
			continue
		}
		// O pedido pode ter sido pago entre o cancelamento e agora: aí não mexe.
		if cur, err := s.Checkout.Orders.Get(o.ID); err != nil || cur.Status != orders.StatusCancelled {
			return
		}
		if err := gw.CancelPayment(cctx, id); err != nil {
			s.notePix(o, fmt.Sprintf("Pix %d não cancelado no Mercado Pago (%v): o QR pode ainda valer até o prazo do pedido", id, err))
			continue
		}
		s.notePix(o, fmt.Sprintf("Pix %d cancelado no Mercado Pago", id))
	}
}

// cancelPixLater roda o cancelPix de cada pedido cancelado em segundo plano (G477): quem
// faz o pedido novo e o painel não esperam o Mercado Pago, que pode demorar (G377). Num
// deploy, o servidor espera esses cancelamentos pelo Drain (G489).
func (s *Server) cancelPixLater(ctx context.Context, cancelled ...orders.Order) {
	if _, ok := s.Checkout.Gateway.(mercadopago.PaymentCanceler); !ok {
		return
	}
	for _, o := range cancelled {
		s.pixCancels.Add(1)
		s.goBackground(func() {
			defer s.pixCancels.Done()
			s.cancelPix(ctx, o)
		}, func(r any) {
			// G889: o valor do panic pode trazer dado do pagamento; vai só o tipo.
			s.logCheckout("pedido #%d: cancelar o Pix no Mercado Pago: erro interno: %s (%T)", o.Number, pixCancelPanicMark, r)
		})
	}
}

// pixCancelPanicMark marca no registro o panic do cancelamento do Pix, sem o valor dele.
const pixCancelPanicMark = "panic_cancelar_pix"

// pendingPayments são os pagamentos ainda pendentes do pedido: os que a busca pela
// referência acha e os que o Mercado Pago já avisou.
func (s *Server) pendingPayments(ctx context.Context, o orders.Order) ([]int64, error) {
	var ids []int64
	for _, a := range o.MP.Attempts {
		if a.Status == "pending" && !slices.Contains(ids, a.PaymentID) {
			ids = append(ids, a.PaymentID)
		}
	}
	found, err := s.Checkout.Gateway.PaymentsByReference(ctx, o.ID)
	if err != nil {
		return ids, err
	}
	for _, p := range found {
		if p.Status == "pending" && !slices.Contains(ids, p.ID) {
			ids = append(ids, p.ID)
		}
	}
	return ids, nil
}

func isPendingPix(p mercadopago.Payment) bool {
	return p.Status == "pending" && p.Method == "pix"
}

func (s *Server) notePix(o orders.Order, note string) {
	s.logCheckout("pedido #%d: %s", o.Number, note)
	if _, err := s.Checkout.Orders.Transact(o.ID, func(cur *orders.Order) error {
		cur.Notes = appendNote(cur.Notes, note)
		return nil
	}); err != nil {
		s.logCheckout("nota do Pix no pedido #%d: %v", o.Number, err)
	}
}
