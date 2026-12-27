package orders

import (
	"testing"
	"time"
)

// G1404: fixa em teste o que o ACEITE-688 achou sem teste (mutantes M4, M5 e M6). O código
// da G1303 já estava certo; estes testes só impedem que ele mude sem ninguém ver.

// O teto é 72 horas depois do prazo, o mesmo tempo em que o servidor ainda consulta o Mercado
// Pago sozinho. Os outros testes usam o nome CardReviewHold, então um teto menor passaria.
func TestCardReviewHoldIs72HoursAfterTheDeadline(t *testing.T) {
	expires := time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC)
	o := inReviewOrder(expires)
	wantHeld(t, "+48h", o, expires.Add(48*time.Hour), true)
	wantHeld(t, "+71h59m", o, expires.Add(72*time.Hour-time.Minute), true)
	wantHeld(t, "+72h", o, expires.Add(72*time.Hour), false)
}

// authorized e in_mediation também são "em análise": o Mercado Pago ainda pode aprovar.
// Vale na situação do pedido e numa tentativa guardada.
func TestAuthorizedAndInMediationHoldStockLikeInProcess(t *testing.T) {
	expires := time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC)
	after := expires.Add(3 * time.Hour)
	for _, status := range []string{"in_process", "authorized", "in_mediation"} {
		if !InReview(status) {
			t.Fatalf("%s: InReview false", status)
		}
		onOrder := inReviewOrder(expires)
		onOrder.MP = MP{Status: status}
		wantHeld(t, status+" no pedido, vencido", onOrder, after, true)

		onAttempt := inReviewOrder(expires)
		onAttempt.MP = MP{Status: "rejected", Attempts: []PaymentAttempt{
			{PaymentID: 1, Status: "rejected"},
			{PaymentID: 2, Status: status, Type: "credit_card"},
		}}
		if !onAttempt.MP.MayCharge() || !onAttempt.CardHolds(after) {
			t.Fatalf("%s numa tentativa: MayCharge=%v CardHolds=%v", status, onAttempt.MP.MayCharge(), onAttempt.CardHolds(after))
		}
	}
	for _, status := range []string{"", "pending", "approved", "rejected", "cancelled", "refunded", "charged_back"} {
		if InReview(status) {
			t.Fatalf("%q: InReview true", status)
		}
	}
}
