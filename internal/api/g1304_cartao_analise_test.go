package api

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// G1304, G1303 e G1305: cartão em análise na página do Mercado Pago. O pagamento "in_process"
// não deixa SiteCardOpen, mas ainda pode ser aprovado. O pedido segue valendo, com o estoque
// reservado, até a resposta (ou o teto de orders.CardReviewHold depois do prazo).

// inReviewOnPage faz o Mercado Pago avisar um pagamento em análise feito na página dele.
func inReviewOnPage(t *testing.T, d *cardDesk) mercadopago.Payment {
	t.Helper()
	o := d.order(t)
	p := mercadopago.Payment{ID: 77, Status: "in_process", ExternalReference: d.id, AmountBRL: o.Totals.TotalBRL, Method: "visa", Type: "credit_card"}
	d.put(p)
	if err := d.f.s.applyPayment(context.Background(), p); err != nil {
		t.Fatal(err)
	}
	if o := wantKept(t, d, d.id, "em análise", orders.StatusPending); o.MP.SiteCardOpen != nil || o.MP.Status != "in_process" {
		t.Fatalf("em análise: %+v", o.MP)
	}
	return p
}

// answerPage traz a resposta do Mercado Pago para o pagamento da página.
func answerPage(t *testing.T, d *cardDesk, p mercadopago.Payment, status string) {
	t.Helper()
	p.Status = status
	d.put(p)
	if err := d.f.s.applyPayment(context.Background(), p); err != nil {
		t.Fatal(err)
	}
	d.f.s.pixCancels.Wait()
}

// Molde de cardkeep_test.go:68, com o cartão em análise na página do Mercado Pago.
func TestNewPixKeepsOldOrderInReviewThenLateApproval(t *testing.T) {
	d := newCardDesk(t) // 2 de 3 unidades, no cartão
	p := inReviewOnPage(t, d)
	pix := sameBuyer(t, d, "pix")
	wantKept(t, d, d.id, "cartão em análise, pedido novo no Pix", orders.StatusPending)
	wantKept(t, d, pix, "pedido no Pix", orders.StatusPending)

	answerPage(t, d, p, "approved")
	old := wantKept(t, d, d.id, "aprovação atrasada", orders.StatusPaid)
	if strings.Contains(old.Notes, "substituído") || strings.Contains(old.Notes, "cancelado") {
		t.Fatalf("antigo pago como cancelado: %q", old.Notes)
	}
	if n := soldUnits(d.f.soldTrades(t)); n != 2 {
		t.Fatalf("vendidas %d, esperado 2", n)
	}
	// O Pix, feito enquanto o cartão esperava, sai: ninguém paga 2x pelo mesmo item.
	if n := wantKept(t, d, pix, "Pix depois da aprovação do cartão", orders.StatusCancelled); n.ReplacedBy != old.Number {
		t.Fatalf("substituído por %d", n.ReplacedBy)
	}
}

func TestNewPixKeepsOldOrderInReviewThenLateRefusal(t *testing.T) {
	for _, status := range []string{"rejected", "cancelled"} {
		t.Run(status, func(t *testing.T) {
			d := newCardDesk(t)
			p := inReviewOnPage(t, d)
			pix := sameBuyer(t, d, "pix")
			answerPage(t, d, p, status)
			wantKept(t, d, d.id, "recusa atrasada", orders.StatusFailed)
			wantKept(t, d, pix, "Pix depois da recusa", orders.StatusPending)
			// Sem nada que ainda cobre, o próximo pedido cancela os anteriores, como antes.
			third := sameBuyer(t, d, "pix")
			wantKept(t, d, d.id, "recusado", orders.StatusCancelled)
			wantKept(t, d, third, "terceiro", orders.StatusPending)
		})
	}
}

// G1303: vencido em análise segura o item; outro comprador acha só o que sobrou, e a
// aprovação tardia vende sem oversold.
func TestExpiredOrderInReviewKeepsTheStock(t *testing.T) {
	for _, late := range []time.Duration{0, time.Hour} { // +2h e +3h da criação
		d := newCardDesk(t) // 2 de 3
		p := inReviewOnPage(t, d)
		d.back(t, orders.ReservationTTL+late)
		wantKept(t, d, d.id, "vencido em análise", orders.StatusExpired)
		rec := d.f.do(t, http.MethodPost, "/api/orders", otherBuyer(validOrderBody(2, 25000)), storefrontHeaders())
		if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "out_of_stock") {
			t.Fatalf("+%s: outro comprador levou as unidades em análise: %d %s", orders.ReservationTTL+late, rec.Code, rec.Body.String())
		}
		mustCreate(t, d.f, otherBuyer(validOrderBody(1, 25000))) // a que sobrou
		answerPage(t, d, p, "approved")
		wantKept(t, d, d.id, "aprovação depois do prazo", orders.StatusPaid)
		if n := soldUnits(d.f.soldTrades(t)); n != 2 {
			t.Fatalf("vendidas %d, esperado 2", n)
		}
	}
}

func TestExpiredOrderInReviewReleasesTheStock(t *testing.T) {
	t.Run("recusa", func(t *testing.T) {
		d := newCardDesk(t)
		p := inReviewOnPage(t, d)
		d.back(t, orders.ReservationTTL+time.Hour)
		answerPage(t, d, p, "rejected")
		wantKept(t, d, d.id, "recusado depois do prazo", orders.StatusFailed)
		mustCreate(t, d.f, otherBuyer(validOrderBody(2, 25000)))
	})
	t.Run("teto", func(t *testing.T) {
		d := newCardDesk(t)
		inReviewOnPage(t, d)
		d.back(t, orders.ReservationTTL+orders.CardReviewHold)
		mustCreate(t, d.f, otherBuyer(validOrderBody(2, 25000)))
	})
}

// G1303 com kit: a linha do kit reserva as unidades do pacote avulso, e o vencido em análise
// segue segurando.
func TestExpiredKitInReviewKeepsTheStock(t *testing.T) {
	k := kitServer(t)                                                     // 10 pacotes; o kit3 leva 3
	o := k.placeOrder(t, kitOrderBody(0, orderLine(k.kit3.SKU, 3, 8000))) // 9 de 10
	d := &cardDesk{f: k.checkoutFixture, gw: &cardGatewayFake{fakeGateway: k.gw}, id: o.ID}
	p := inReviewOnPage(t, d)
	d.back(t, orders.ReservationTTL+time.Hour)
	wantKept(t, d, d.id, "kit vencido em análise", orders.StatusExpired)
	if rec := k.do(t, http.MethodPost, "/api/orders", kitOrderBody(1, orderLine(packSKU, 2, 3000)), storefrontHeaders()); rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "out_of_stock") {
		t.Fatalf("kit em análise: outro comprador levou: %d %s", rec.Code, rec.Body.String())
	}
	k.placeOrder(t, kitOrderBody(1, orderLine(packSKU, 1, 3000))) // o que sobrou
	answerPage(t, d, p, "approved")
	wantKept(t, d, d.id, "kit aprovado depois do prazo", orders.StatusPaid)
	if sold := k.packUnits(t, "sold"); sold != 9 {
		t.Fatalf("vendidos %d pacotes, esperado 9", sold)
	}
}

// G1305: a recuperação pula o pedido em análise e, quando a análise acaba em recusa ou no
// teto, ele entra na recuperação normal contando dali, sem perder a vez.
func TestRecoveryWaitsForCardReview(t *testing.T) {
	now := recoveryClock
	review := func(id string, expires time.Time) orders.Order {
		o := recoveryOrderAt(id, expires, orders.StatusPending, "62 99999-0101")
		o.PaymentMethod = orders.PaymentCard
		o.MP.Status = "in_process"
		o.MP.Attempts = []orders.PaymentAttempt{{PaymentID: 77, Status: "in_process", Type: "credit_card"}}
		return o
	}
	inReview := review("analise", now.Add(-20*time.Hour)) // vencido há 20h, ainda em análise
	if _, _, ok := failedAt(inReview, now); ok {
		t.Fatal("pedido em análise entrou na recuperação")
	}
	if got := candidateIDs(recoveryCandidates([]orders.Order{inReview}, now, false)); len(got) != 0 {
		t.Fatalf("candidatos com cartão em análise: %v", got)
	}

	// Recusado há 30 min, depois de 20h em análise: entra, contando da recusa.
	refused := review("recusado", now.Add(-20*time.Hour))
	refused.Status = orders.StatusFailed
	refused.MP.Status = "rejected"
	refused.MP.Attempts[0].Status = "rejected"
	refused.UpdatedAt = now.Add(-30 * time.Minute)
	if at, reason, ok := failedAt(refused, now); !ok || !at.Equal(refused.UpdatedAt) || reason != recoveryReasonFail {
		t.Fatalf("recusa depois da análise: %v %s %v", at, reason, ok)
	}
	if got := candidateIDs(recoveryCandidates([]orders.Order{refused}, now, false)); len(got) != 1 {
		t.Fatalf("recusado depois da análise ficou de fora: %v", got)
	}

	// Teto da análise há 30 min: entra, contando do teto, com o motivo de antes.
	capped := review("teto", now.Add(-orders.CardReviewHold-30*time.Minute))
	if at, reason, ok := failedAt(capped, now); !ok || !at.Equal(capped.ExpiresAt.Add(orders.CardReviewHold)) || reason != recoveryReasonLate {
		t.Fatalf("teto da análise: %v %s %v", at, reason, ok)
	}
	if got := candidateIDs(recoveryCandidates([]orders.Order{capped}, now, false)); len(got) != 1 {
		t.Fatalf("pedido no teto da análise ficou de fora: %v", got)
	}
}
