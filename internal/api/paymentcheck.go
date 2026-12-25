package api

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// Consulta do pedido vencido: quando o pedido vence sem pagamento, o servidor
// pergunta ao Mercado Pago pela referência do pedido e guarda as tentativas, para
// uma recusa não depender só do aviso assinado. O pedido cancelado (G909) e o recusado
// (G917) com preferência entram na mesma consulta (ver paymentCheckDue).
//
// Recusa e pagamento em análise: só registra, sem mudar situação, estoque, cupom nem
// mensagem do pedido. Pagamento aprovado (G908): grava como o aviso do Mercado Pago
// grava, pelo mesmo applyPayment. No pedido cancelado, o applyPayment só registra e põe
// em Problemas (parkPaidAfterCancel, G909), como no aviso. Vale só o que o Mercado Pago
// devolve como approved na leitura pelo número do pagamento, com a referência deste
// pedido; nunca pelo valor.
// Assim o pagamento feito na página do Mercado Pago não se perde quando o aviso não
// grava (disco fora) e os reenvios acabam. A mesma rodada resolve o envio de cartão em
// aberto (checkOpenCard) e tenta de novo o pedido pago que espera a baixa no estoque
// (checkStockPending). Roda fora do checkout: o vencimento é uma conta de hora
// (orders.EffectiveStatus) e não espera esta consulta, e nenhuma trava do arquivo de
// pedidos fica presa durante a chamada.
const (
	paymentCheckTimeout = 8 * time.Second
	paymentCheckMaxAge  = 72 * time.Hour
	paymentCheckPerTick = 5
	paymentCheckMaxWait = 30 * time.Minute
)

// paymentCheckAfter são os momentos da consulta, contados do vencimento. A segunda
// e a terceira pegam a busca do Mercado Pago atrasada e o pagamento que estava em
// análise.
var paymentCheckAfter = []time.Duration{2 * time.Minute, 30 * time.Minute, 6 * time.Hour}

// paymentCheckDue diz se o pedido venceu, foi cancelado ou foi recusado sem pagamento
// e tem consulta a fazer.
//
// Cancelado (G909): o pedido trocado por outro do mesmo comprador, cancelado no painel
// ou abandonado depois de ter a preferência segue com a página do Mercado Pago pagável
// até o ExpiresAt, e o pagamento feito nela dependia só do aviso. A consulta é a mesma
// do vencido, contada do ExpiresAt, quando a página já não aceita pagamento. O cancelado
// que já tem pagamento aprovado registrado fica de fora: é o oversold cancelado no
// painel, com o pagamento já conhecido, e a consulta venderia o estoque de novo.
//
// Recusado (G917): a recusa não fecha a página do Mercado Pago. O comprador pode pagar
// nela com outro cartão até o ExpiresAt, e esse pagamento também dependia só do aviso.
// Mesma regra do cancelado: a consulta conta do ExpiresAt, e o recusado que já tem
// aprovado registrado (o pago com valor diferente do total) fica de fora, para a
// consulta não gravar o mesmo pagamento e a mesma nota de novo. O aprovado achado vai
// pelo applyPayment, igual ao aviso atrasado de um recusado (G667).
func paymentCheckDue(o orders.Order, now time.Time) bool {
	if o.MP.PreferenceID == "" || o.ID == "" {
		return false
	}
	switch orders.EffectiveStatus(o, now) {
	case orders.StatusExpired:
	case orders.StatusCancelled, orders.StatusFailed:
		if !o.PaidAt.IsZero() || o.MP.HasApproved() {
			return false
		}
	default:
		return false
	}
	if now.After(o.ExpiresAt.Add(paymentCheckMaxAge)) {
		return false
	}
	for _, after := range paymentCheckAfter {
		at := o.ExpiresAt.Add(after)
		if !now.Before(at) && o.MP.CheckedAt.Before(at) {
			return true
		}
	}
	return false
}

// RunPaymentCheck consulta até o ctx acabar. Se o Mercado Pago falha, espera cada
// vez mais (até paymentCheckMaxWait) antes de perguntar de novo.
func (s *Server) RunPaymentCheck(ctx context.Context, every time.Duration) {
	wait := every
	for {
		if s.paymentCheckTick(ctx) == nil {
			wait = every
		} else {
			wait = min(wait*2, paymentCheckMaxWait)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
	}
}

// paymentCheckTick faz uma rodada. O recover existe porque um panic numa goroutine
// derruba o servidor inteiro, e esta consulta não pode derrubar a loja.
func (s *Server) paymentCheckTick(ctx context.Context) (err error) {
	defer func() {
		if r := recover(); r != nil {
			err = errors.New("panic")
			s.logCheckout("consulta de vencidos: panic, a rodada parou")
		}
	}()
	if s.Checkout.Gateway == nil || s.Checkout.Orders == nil {
		return nil
	}
	all, err := s.Checkout.Orders.List()
	if err != nil {
		s.logCheckout("consulta de vencidos: lista de pedidos: %v", err)
		return err
	}
	asked := 0
	for _, o := range all {
		if ctx.Err() != nil || asked == paymentCheckPerTick {
			break
		}
		now := time.Now()
		check := s.checkExpiredOrder
		if o.StockPending != nil {
			if !stockPendingDue(o, now) {
				continue
			}
			check = s.checkStockPending
		} else if openCardDue(o, now) {
			check = s.checkOpenCard
		} else if !paymentCheckDue(o, now) {
			continue
		}
		asked++
		// Uma falha não impede os outros da rodada: um pedido que sempre falha
		// travaria a consulta dos mais antigos.
		if e := check(ctx, o); e != nil {
			s.logCheckout("consulta do pedido #%d: %v", o.Number, e)
			err = e
		}
	}
	return err
}

// stockPendingDue diz se está na hora de tentar de novo a baixa de um pedido já pago. As
// tentativas se espaçam com a idade, de 1 a 30 minutos, e não param: o dinheiro já entrou.
func stockPendingDue(o orders.Order, now time.Time) bool {
	p := o.StockPending
	return p != nil && now.Sub(p.LastTry) >= min(max(time.Minute, p.LastTry.Sub(p.Since)/4), paymentCheckMaxWait)
}

// checkStockPending pergunta de novo pelo pagamento e refaz a baixa. O estoque que não grava
// só vai ao log: não é falha do Mercado Pago, e não atrasa a consulta dos outros pedidos.
func (s *Server) checkStockPending(ctx context.Context, o orders.Order) error {
	cctx, cancel := context.WithTimeout(ctx, paymentCheckTimeout)
	pay, err := s.Checkout.Gateway.GetPayment(cctx, o.StockPending.PaymentID)
	cancel()
	if err != nil {
		return err
	}
	if pay.ExternalReference != o.ID {
		return fmt.Errorf("pagamento %d não é deste pedido", pay.ID)
	}
	if err := s.applyPayment(ctx, pay); err != nil {
		s.logCheckout("nova tentativa da baixa: %v", err)
		return nil
	}
	if cur, err := s.Checkout.Orders.Get(o.ID); err == nil && cur.StockPending == nil {
		s.logCheckout("pedido #%d: a baixa pendente terminou em %s", cur.Number, cur.Status)
	}
	return nil
}

func (s *Server) checkExpiredOrder(ctx context.Context, o orders.Order) error {
	asked := time.Now()
	cctx, cancel := context.WithTimeout(ctx, paymentCheckTimeout)
	found, err := s.Checkout.Gateway.PaymentsByReference(cctx, o.ID)
	cancel()
	if err != nil {
		return err
	}
	// O aprovado é gravado antes de marcar a consulta: se a leitura ou a gravação
	// falha, o pedido segue sem resposta e a próxima rodada tenta de novo. O registro
	// abaixo não repete a tentativa: a gravada agora é mais nova que a pergunta.
	for _, p := range found {
		if p.Status != "approved" {
			continue
		}
		pay, ok, err := s.approvedFor(ctx, o, p.ID)
		if err != nil {
			return err
		}
		if !ok {
			continue
		}
		if err := s.applyPayment(ctx, pay); err != nil {
			return fmt.Errorf("gravar o pagamento %d: %w", pay.ID, err)
		}
		// O cancelado pago fica cancelado, em Problemas: a linha é do applyPayment.
		if got, err := s.Checkout.Orders.Get(o.ID); err == nil && got.Status != orders.StatusCancelled {
			s.logCheckout("consulta do pedido #%d: pagamento %d aprovado, gravado pela consulta: pedido %s", o.Number, pay.ID, settledLabel(got.Status))
		}
	}
	// Esta gravação só anota a consulta e as tentativas vistas: não muda o pedido, e por
	// isso não mexe no UpdatedAt. No recusado ele é a hora da falha, que marca o envio
	// e a janela da recuperação (G917). O aprovado acima passa pelo applyPayment, que
	// muda o pedido e anda o UpdatedAt como o aviso.
	var lines []string
	_, err = s.Checkout.Orders.TransactKeepUpdated(o.ID, func(cur *orders.Order) error {
		now := time.Now()
		status := orders.EffectiveStatus(*cur, now)
		cur.MP.CheckedAt = asked
		for _, p := range found {
			if !cur.MP.RecordFound(attemptFromSearch(p, status), asked, now) {
				continue
			}
			line := fmt.Sprintf("consulta do pedido #%d: pagamento %d %s (%s)", cur.Number, p.ID, p.Status, p.StatusDetail)
			if p.Status == "approved" && cur.PaidAt.IsZero() {
				line += ": APROVADO e o pedido segue " + string(status) + ", conferir no Mercado Pago"
			}
			lines = append(lines, line)
		}
		return nil
	})
	if err != nil {
		return err
	}
	for _, line := range lines {
		s.logCheckout("%s", line)
	}
	return nil
}

// approvedFor lê o pagamento id no Mercado Pago e diz se ele está aprovado e é deste
// pedido (external_reference). A busca só aponta o número: a situação e a referência
// valem pela leitura, como no aviso.
func (s *Server) approvedFor(ctx context.Context, o orders.Order, id int64) (mercadopago.Payment, bool, error) {
	cctx, cancel := context.WithTimeout(ctx, paymentCheckTimeout)
	defer cancel()
	pay, err := s.Checkout.Gateway.GetPayment(cctx, id)
	if err != nil {
		return mercadopago.Payment{}, false, fmt.Errorf("ler o pagamento %d: %w", id, err)
	}
	return pay, pay.ID == id && pay.Status == "approved" && pay.ExternalReference == o.ID, nil
}

// settledLabel é a situação do pedido depois do aprovado gravado. Sem estoque vira
// oversold, com a nota no pedido e o alerta "Sem estoque" do painel, como no aviso.
func settledLabel(st orders.Status) string {
	if st == orders.StatusOversold {
		return "oversold, pago sem estoque: ver Problemas no painel"
	}
	return string(st)
}

func attemptFromSearch(p mercadopago.PaymentResult, status orders.Status) orders.PaymentAttempt {
	return orders.PaymentAttempt{PaymentID: p.ID, Status: p.Status, StatusDetail: p.StatusDetail, OrderStatus: status, CreatedAt: p.CreatedAt}
}

// refusedPerMinute limita as linhas de aviso recusado: o endereço é público, e sem
// teto qualquer um enche o log.
const refusedPerMinute = 30

// logRefusedNotice registra o número e a hora de um aviso recusado (401), nada do
// corpo. O número vem de quem chamou e não foi conferido: serve para procurar no
// Mercado Pago, não prova pagamento. O que não é número não vai para o log.
func (s *Server) logRefusedNotice(dataID string, now time.Time) {
	s.refusedMu.Lock()
	if minute := now.Truncate(time.Minute); !s.refusedMinute.Equal(minute) {
		s.refusedMinute, s.refusedCount = minute, 0
	}
	s.refusedCount++
	count := s.refusedCount
	s.refusedMu.Unlock()
	if count > refusedPerMinute {
		return
	}
	id := "sem número"
	if n, err := strconv.ParseInt(dataID, 10, 64); err == nil && n > 0 {
		id = strconv.FormatInt(n, 10)
	}
	s.logCheckout("aviso recusado (401): pagamento %s às %s", id, now.In(saoPaulo).Format(time.RFC3339))
}
