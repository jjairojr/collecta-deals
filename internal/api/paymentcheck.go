package api

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// Consulta do pedido vencido: quando o pedido vence sem pagamento, o servidor
// pergunta ao Mercado Pago pela referência do pedido e guarda as tentativas, para
// uma recusa não depender só do aviso assinado. O pedido cancelado com preferência
// entra na mesma consulta (G909, ver paymentCheckDue).
//
// Recusa e pagamento em análise: só registra, sem mudar situação, estoque, cupom nem
// mensagem do pedido. Pagamento aprovado (G908): grava como o aviso do Mercado Pago
// grava, pelo mesmo applyPayment. No pedido cancelado, só registra e põe em Problemas
// (parkPaidAfterCancel). Vale só o que o Mercado Pago devolve como approved
// na leitura pelo número do pagamento, com a referência deste pedido; nunca pelo valor.
// Assim o pagamento feito na página do Mercado Pago não se perde quando o aviso não
// grava (disco fora) e os reenvios acabam. O envio de cartão em aberto a mesma rodada
// resolve (checkOpenCard). Roda fora do checkout: o vencimento é uma conta de hora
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

// paymentCheckDue diz se o pedido venceu ou foi cancelado sem pagamento e tem
// consulta a fazer.
//
// Cancelado (G909): o pedido trocado por outro do mesmo comprador, cancelado no painel
// ou abandonado depois de ter a preferência segue com a página do Mercado Pago pagável
// até o ExpiresAt, e o pagamento feito nela dependia só do aviso. A consulta é a mesma
// do vencido, contada do ExpiresAt, quando a página já não aceita pagamento. O cancelado
// que já tem pagamento aprovado registrado fica de fora: é o oversold cancelado no
// painel, com o pagamento já conhecido, e a consulta venderia o estoque de novo.
func paymentCheckDue(o orders.Order, now time.Time) bool {
	if o.MP.PreferenceID == "" || o.ID == "" {
		return false
	}
	switch orders.EffectiveStatus(o, now) {
	case orders.StatusExpired:
	case orders.StatusCancelled:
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
		if openCardDue(o, now) {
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
		parked, err := s.parkPaidAfterCancel(o.ID, pay)
		if err != nil {
			return fmt.Errorf("registrar o pagamento %d: %w", pay.ID, err)
		}
		if parked {
			s.logCheckout("consulta do pedido #%d: pagamento %d aprovado com o pedido cancelado: registrado, sem estoque nem cupom, ver Problemas no painel", o.Number, pay.ID)
			continue
		}
		if err := s.applyPayment(ctx, pay); err != nil {
			return fmt.Errorf("gravar o pagamento %d: %w", pay.ID, err)
		}
		if got, err := s.Checkout.Orders.Get(o.ID); err == nil {
			s.logCheckout("consulta do pedido #%d: pagamento %d aprovado, gravado pela consulta: pedido %s", o.Number, pay.ID, settledLabel(got.Status))
		}
	}
	var lines []string
	_, err = s.Checkout.Orders.Transact(o.ID, func(cur *orders.Order) error {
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

// parkPaidAfterCancel registra o pagamento aprovado que a consulta achou num pedido
// cancelado (qualquer cancelado: no painel, trocado por outro ou abandonado). Decisão do
// CEO (21/12): o pedido não vira pago, não reserva nem vende estoque, não usa cupom e
// não manda mensagem. Fica cancelado, com o pagamento (número, valor e data) nas
// tentativas e a nota "pago depois de cancelado", e a loja decide no painel entre enviar
// e estornar. Motivo: o pedido trocado já tem o pedido novo do mesmo comprador, e o
// estoque seria reservado 2 vezes. A nota leva "pagamento duplicado N", a marca que põe
// o pedido em Problemas, no aviso de pagamento a mais, com o "Já resolvi"
// (web/src/extraPayment.ts). Devolve false se o pedido não está cancelado: aí vale a
// regra do vencido (applyPayment).
func (s *Server) parkPaidAfterCancel(id string, pay mercadopago.Payment) (bool, error) {
	parked := false
	_, err := s.Checkout.Orders.Transact(id, func(o *orders.Order) error {
		now := time.Now()
		status := orders.EffectiveStatus(*o, now)
		if status != orders.StatusCancelled {
			return nil
		}
		parked = true
		o.MP.RecordAttempt(orders.PaymentAttempt{
			PaymentID: pay.ID, Status: pay.Status, StatusDetail: pay.StatusDetail, Method: pay.Method, Type: pay.Type,
			Installments: pay.Installments, AmountBRL: pay.AmountBRL, OrderStatus: status, CreatedAt: pay.CreatedAt,
		}, now)
		if !strings.Contains(o.Notes, duplicateMark(pay.ID)) {
			o.Notes = appendNote(o.Notes, paidAfterCancelNote(pay))
		}
		o.UpdatedAt = now
		return nil
	})
	return parked, err
}

func duplicateMark(id int64) string { return fmt.Sprintf("pagamento duplicado %d", id) }

// paidAfterCancelNote é a nota do pedido cancelado pago: o número, o valor e a hora do
// pagamento no Mercado Pago, e o que a loja decide.
func paidAfterCancelNote(pay mercadopago.Payment) string {
	when := "hora não informada"
	if !pay.CreatedAt.IsZero() {
		when = pay.CreatedAt.In(saoPaulo).Format("02/01 15:04")
	}
	amount := strings.Replace(strconv.FormatFloat(pay.AmountBRL, 'f', 2, 64), ".", ",", 1)
	return fmt.Sprintf("pago depois de cancelado: %s, R$ %s em %s; a loja decide entre enviar e estornar", duplicateMark(pay.ID), amount, when)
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
