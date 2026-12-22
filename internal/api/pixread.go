package api

import (
	"context"
	"sync"
	"time"

	"opdeals/internal/orders"
)

// Conferência do Pix do site na leitura do pedido (G808, lote 259). Quando o aviso
// do Mercado Pago não chega, a página do pedido pendente pergunta ao Mercado Pago pelo
// mesmo caminho do ?payment_id=: no máximo 1 vez a cada pixReadEvery por pedido, com
// limite de pixReadTimeout. Falha ou demora não muda nada: o pedido segue esperando.
const (
	pixReadEvery = 30 * time.Second
	// pixReadKeep é quantos pedidos a memória da vez guarda antes de limpar os antigos.
	pixReadKeep = 512
)

// pixReadTimeout é variável só para o teste da demora não esperar 5 s.
var pixReadTimeout = 5 * time.Second

// pixReads guarda, por pedido, a hora da última conferência. Só na memória.
type pixReads struct {
	mu   sync.Mutex
	last map[string]time.Time
}

// take reserva a vez do pedido: true quando a última conferência tem pixReadEvery
// ou mais. A vez fica marcada antes da pergunta, e leituras juntas fazem 1 só.
func (p *pixReads) take(id string, now time.Time) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	if at, ok := p.last[id]; ok && now.Sub(at) < pixReadEvery {
		return false
	}
	if p.last == nil {
		p.last = map[string]time.Time{}
	}
	if len(p.last) >= pixReadKeep {
		for k, at := range p.last {
			if now.Sub(at) >= pixReadEvery {
				delete(p.last, k)
			}
		}
	}
	p.last[id] = now
	return true
}

// pixReadDue diz se a leitura deve conferir o Pix do site no Mercado Pago. Só o
// pedido pendente (antes das 2 h) com Pix do site; pago, vencido ou cancelado não.
func pixReadDue(o orders.Order, now time.Time) bool {
	return o.MP.Pix != nil && o.MP.Pix.PaymentID != 0 && orders.EffectiveStatus(o, now) == orders.StatusPending
}

// alreadyRecorded diz se o pedido já guarda esta mesma situação do pagamento. Aí a
// conferência não regrava o arquivo de pedidos a cada 30 s.
func alreadyRecorded(o orders.Order, id int64, status, detail string) bool {
	for _, a := range o.MP.Attempts {
		if a.PaymentID == id {
			return a.Status == status && a.StatusDetail == detail
		}
	}
	return false
}

// checkSitePix confere o Pix do site do pedido o e devolve o pedido relido quando
// o pagamento mudou. asked é o pagamento já conferido nesta leitura (?payment_id=).
func (s *Server) checkSitePix(ctx context.Context, o orders.Order, asked int64) (orders.Order, bool) {
	now := time.Now()
	if s.Checkout.Gateway == nil || !pixReadDue(o, now) {
		return o, false
	}
	pid := o.MP.Pix.PaymentID
	if !s.pixReads.take(o.ID, now) || asked == pid {
		return o, false
	}
	cctx, cancel := context.WithTimeout(ctx, pixReadTimeout)
	defer cancel()
	pay, err := s.Checkout.Gateway.GetPayment(cctx, pid)
	if err != nil || pay.ID != pid || pay.ExternalReference != o.ID {
		return o, false
	}
	if alreadyRecorded(o, pay.ID, pay.Status, pay.StatusDetail) {
		return o, false
	}
	if err := s.applyPayment(ctx, pay); err != nil {
		s.logCheckout("sync payment %d: %v", pid, err)
		return o, false
	}
	fresh, err := s.Checkout.Orders.Get(o.ID)
	if err != nil {
		return o, false
	}
	return fresh, true
}
