package api

import (
	"testing"
	"time"

	"opdeals/internal/orders"
)

// G1404: fixa em teste o que o ACEITE-688 achou sem teste (mutantes M13 e M18). Os dois
// casos vêm das sondas do QA. O código da #688 já estava certo.

// O pedido antigo, com envio aberto, é aprovado depois. O pedido novo do mesmo comprador, com
// cartão em análise na página do Mercado Pago (sem SiteCardOpen), segue pendente: ele ainda
// pode cobrar, então não é cancelado como "o pedido anterior foi pago".
func TestLateApprovalKeepsNewerOrderInReviewOnPage(t *testing.T) {
	d := newCardDesk(t)
	moreStock(t, d.f)
	openUnanswered(t, d, "approved")
	old := keptStatus(t, d, d.id)
	newer := &cardDesk{f: d.f, gw: d.gw, id: sameBuyer(t, d, "card")}
	inReviewOnPage(t, newer)
	approveLate(t, d, old)
	if o := wantKept(t, d, newer.id, "novo em análise depois do antigo pago", orders.StatusPending); o.ReplacedBy != 0 {
		t.Fatalf("novo em análise marcado como trocado pelo #%d", o.ReplacedBy)
	}
}

// Recusado, mas com outra tentativa ainda em análise: o pedido segurou o item até o teto,
// então na recuperação conta do teto, não da recusa antiga. Recusa depois do teto conta dela.
func TestRefusedWithAttemptInReviewCountsFromTheCap(t *testing.T) {
	now := time.Now()
	exp := now.Add(-orders.CardReviewHold - time.Hour)
	attempts := []orders.PaymentAttempt{{PaymentID: 1, Status: "in_process"}, {PaymentID: 2, Status: "rejected"}}
	o := orders.Order{Status: orders.StatusFailed, ExpiresAt: exp, UpdatedAt: exp.Add(-time.Hour),
		MP: orders.MP{Status: "rejected", Attempts: attempts}}
	at, why, ok := failedAt(o, now)
	if !ok || why != recoveryReasonFail || !at.Equal(exp.Add(orders.CardReviewHold)) {
		t.Fatalf("recusa antes do teto: at=%v why=%q ok=%v, esperado o teto %v", at, why, ok, exp.Add(orders.CardReviewHold))
	}

	late := o
	late.UpdatedAt = now.Add(-time.Minute)
	if at, _, ok := failedAt(late, now); !ok || !at.Equal(late.UpdatedAt) {
		t.Fatalf("recusa depois do teto: at=%v ok=%v, esperado a recusa %v", at, ok, late.UpdatedAt)
	}
}
