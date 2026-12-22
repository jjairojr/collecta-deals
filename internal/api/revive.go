package api

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"

	"opdeals/internal/orders"
)

// G920, regra do CEO (21/12): o cancelado pago depois (G909, parkPaidAfterCancel) passa
// para Pago no painel só com as 4 travas, nesta ordem de conferência:
//  1. o pedido tem a nota "pago depois de cancelado" de um pagamento ainda aprovado, e só
//     esse pagamento está aprovado;
//  2. o valor aprovado é igual ao total do pedido;
//  4. o pedido que trocou este (#M: SupersededBy ou ReplacedBy) não está pendente nem pago;
//  3. o estoque dá sem tirar a reserva de ninguém, e é vendido como no oversold → pago.
//
// A 4 vem antes da 3 porque a 3 pode abrir embalagem: a recusa pelo #M não mexe no estoque.
// O cupom não é reservado de novo, o cliente não recebe mensagem automática (Revived) e a
// nota diz quem mudou e quando.

// revivedBy é quem passou para Pago. O painel só manda a senha de admin, sem nome.
const revivedBy = "painel (senha de admin)"

var parkedMarkRe = regexp.MustCompile(`pago depois de cancelado: pagamento duplicado (\d+)`)

func parkedMark(notes string, id int64) bool {
	for _, m := range parkedMarkRe.FindAllStringSubmatch(notes, -1) {
		if m[1] == strconv.FormatInt(id, 10) {
			return true
		}
	}
	return false
}

// settledMark é a marca do "Já resolvi" do painel (web/src/extraPayment.ts).
func settledMark(notes string, id int64) bool {
	return regexp.MustCompile(`(?i)pagamento ` + strconv.FormatInt(id, 10) + ` resolvido`).MatchString(notes)
}

func reais(v float64) string {
	return strings.Replace(strconv.FormatFloat(v, 'f', 2, 64), ".", ",", 1)
}

// parkedPayment acha o pagamento da trava 1. Devolve o motivo da recusa quando não há.
func parkedPayment(o orders.Order) (orders.PaymentAttempt, string) {
	var parked, approved []orders.PaymentAttempt
	for _, a := range o.MP.Attempts {
		if a.Status != "approved" {
			continue
		}
		approved = append(approved, a)
		if parkedMark(o.Notes, a.PaymentID) {
			parked = append(parked, a)
		}
	}
	switch {
	case len(parked) == 0 && !parkedMarkRe.MatchString(o.Notes):
		return orders.PaymentAttempt{}, `o pedido não tem a nota "pago depois de cancelado"`
	case len(parked) == 0:
		return orders.PaymentAttempt{}, "o pagamento pago depois de cancelado não está mais aprovado no Mercado Pago"
	case len(parked) > 1:
		return orders.PaymentAttempt{}, "o pedido tem mais de um pagamento pago depois de cancelado: resolva no Mercado Pago antes"
	case len(approved) > 1 || o.MP.Status == "approved":
		return orders.PaymentAttempt{}, "o pedido tem outro pagamento aprovado além do pago depois de cancelado: resolva antes"
	}
	p := parked[0]
	if settledMark(o.Notes, p.PaymentID) {
		return orders.PaymentAttempt{}, fmt.Sprintf("o pagamento nº %d já está marcado como resolvido", p.PaymentID)
	}
	if p.AmountBRL <= 0 {
		return orders.PaymentAttempt{}, fmt.Sprintf("o valor do pagamento nº %d não ficou registrado", p.PaymentID)
	}
	return p, ""
}

// replacementBlocks diz por que o #M (o pedido que trocou este) impede: pendente ou pago.
// O #M que não está na lista também impede: sem ele não dá para conferir.
func replacementBlocks(o orders.Order, others []*orders.Order, now time.Time) string {
	for _, m := range []int{o.SupersededBy, o.ReplacedBy} {
		if m == 0 || m == o.Number {
			continue
		}
		var found *orders.Order
		for _, n := range others {
			if n.Number == m {
				found = n
				break
			}
		}
		if found == nil {
			return fmt.Sprintf("não achei o #%d, que trocou este pedido: confira antes", m)
		}
		switch orders.EffectiveStatus(*found, now) {
		case orders.StatusPending, orders.StatusPaid, orders.StatusOversold, orders.StatusShipped, orders.StatusDelivered, orders.StatusVault:
			return fmt.Sprintf("cancele o #%d antes", m)
		}
	}
	return ""
}

// revive passa o cancelado pago depois para Pago, com as travas da G920. bad é a recusa
// (o pedido não muda); opened diz se abriu embalagem; partial é a baixa que parou no meio
// (o pedido segue cancelado, com a nota, como no oversold → pago).
//
// G921: notesBefore são as notas de antes da edição do mesmo PATCH. A trava 1 olha para
// elas: apagar o "resolvido" ou escrever a nota "pago depois de cancelado" junto com o
// Pago não abre a trava. O "resolvido" escrito na mesma edição também recusa.
//
// G926: checked é o pagamento que o Mercado Pago confirmou antes da transação
// (checkParkedPayment). Outro pagamento na trava 1 recusa: ninguém o conferiu.
func (s *Server) revive(o *orders.Order, others []*orders.Order, notesBefore string, checked int64, now time.Time) (bad string, opened bool, partial string, err error) {
	if o.Vault != nil || o.VaultShip != nil {
		return "pedido do cofre: o painel não passa para Pago", false, "", nil
	}
	saved := *o
	saved.Notes = notesBefore
	pay, why := parkedPayment(saved)
	if why == "" && settledMark(o.Notes, pay.PaymentID) {
		why = fmt.Sprintf("o pagamento nº %d já está marcado como resolvido", pay.PaymentID)
	}
	if why != "" {
		return why, false, "", nil
	}
	if pay.PaymentID != checked {
		return reviveCheckFailed(pay.PaymentID), false, "", nil
	}
	// Igual no centavo: a tolerância de 1 centavo do settle não vale aqui.
	if cents(pay.AmountBRL) != cents(o.Totals.TotalBRL) {
		return fmt.Sprintf("o pagamento nº %d foi de R$ %s e o pedido é de R$ %s: valores diferentes", pay.PaymentID, reais(pay.AmountBRL), reais(o.Totals.TotalBRL)), false, "", nil
	}
	if m := replacementBlocks(*o, others, now); m != "" {
		return m, false, "", nil
	}
	if err := s.adoptRecordedSales(o); err != nil {
		return "", false, "", err
	}
	held := make([]orders.Order, 0, len(others))
	for _, n := range others {
		held = append(held, *n)
	}
	taken, err := s.takesReserved(*o, orders.ReservedBy(held, now))
	if err != nil {
		return "", false, "", err
	}
	if taken {
		return "sem estoque livre: a unidade está reservada para outro pedido", false, "", nil
	}
	plan, packs, short, err := s.planStock(*o)
	if err != nil {
		return "", packs, "", err
	}
	if short != "" {
		return short + ": dê entrada no estoque antes de passar o pedido para Pago", packs, "", nil
	}
	if failed := s.sellStock(o, plan, now); failed != "" {
		o.Notes = appendNote(o.Notes, failed)
		return "", packs, failed, nil
	}
	o.StockReturnedAt = time.Time{}
	o.DropClosedReturns()
	rev := orders.Revived{At: now, By: revivedBy, PaymentID: pay.PaymentID}
	if err := orders.Revive(o, rev); err != nil {
		return "", packs, "", err
	}
	// O pagamento que vale passa a ser o pago depois: o aviso repetido dele não vira
	// "pagamento a mais", e a devolução dele no Mercado Pago passa o pedido para Estornado.
	o.MP.PaymentID = pay.PaymentID
	o.MP.Status = pay.Status
	o.MP.StatusDetail = pay.StatusDetail
	o.MP.Method = pay.Method
	o.MP.Installments = pay.Installments
	o.Notes = appendNote(o.Notes, fmt.Sprintf("passado de cancelado para Pago por %s em %s, com o pagamento nº %d; sem mensagem automática ao cliente",
		revivedBy, now.In(saoPaulo).Format("02/01 15:04"), pay.PaymentID))
	if !o.CouponsReleasedAt.IsZero() {
		o.Notes = appendNote(o.Notes, "cupons liberados antes do pagamento")
	}
	return "", packs, "", nil
}
