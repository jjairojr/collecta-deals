package orders

import (
	"testing"
	"time"
)

// G1303: o pedido com cartão que ainda pode cobrar segura o estoque depois do prazo, até a
// recusa ou o cancelamento do Mercado Pago, ou até CardReviewHold depois do prazo. Vale
// igual para carta avulsa e para kit (a linha do kit reserva Units unidades do StockSKU).

func inReviewOrder(expires time.Time) Order {
	return Order{
		Status:    StatusPending,
		CreatedAt: expires.Add(-ReservationTTL),
		ExpiresAt: expires,
		Lines: []Line{
			{SKU: "single|teach", Qty: 2},
			{SKU: "kit|teach6", Qty: 1, Units: 6, StockSKU: "single|kitbase"},
		},
		MP: MP{Status: "in_process", Attempts: []PaymentAttempt{{PaymentID: 77, Status: "in_process", Type: "credit_card"}}},
	}
}

func wantHeld(t *testing.T, what string, o Order, now time.Time, want bool) {
	t.Helper()
	got := ReservedBy([]Order{o}, now)
	if want {
		if got["single|teach"] != 2 || got["single|kitbase"] != 6 || !o.Reserves(now) {
			t.Fatalf("%s: reserva %v, esperado 2 avulsas e 6 do kit", what, got)
		}
		return
	}
	if len(got) != 0 || o.Reserves(now) {
		t.Fatalf("%s: segue reservando %v", what, got)
	}
}

func TestCardInReviewHoldsStockUntilTheCap(t *testing.T) {
	expires := time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC)
	o := inReviewOrder(expires)
	wantHeld(t, "no prazo", o, expires.Add(-time.Hour), true)
	if got := EffectiveStatus(o, expires.Add(time.Hour)); got != StatusExpired {
		t.Fatalf("depois do prazo o pedido segue vencido na tela: %s", got)
	}
	wantHeld(t, "+2h, vencido em análise", o, expires, true)
	wantHeld(t, "+3h, vencido em análise", o, expires.Add(time.Hour), true)
	wantHeld(t, "1s antes do teto", o, expires.Add(CardReviewHold-time.Second), true)
	wantHeld(t, "no teto", o, expires.Add(CardReviewHold), false)

	// O envio do cartão do site em aberto conta igual.
	site := inReviewOrder(expires)
	site.MP = MP{SiteCardOpen: &SiteCardSend{Key: "k", At: expires.Add(-time.Hour)}}
	wantHeld(t, "envio do site em aberto, vencido", site, expires.Add(time.Hour), true)
	site.MP.SiteCardOpen = nil
	wantHeld(t, "envio do site fechado", site, expires.Add(time.Hour), false)

	// O Pix sem pagar não muda: vencido, solta.
	pix := inReviewOrder(expires)
	pix.MP = MP{Pix: &PixCharge{ExpiresAt: expires}}
	wantHeld(t, "Pix vencido", pix, expires.Add(time.Minute), false)
}

func TestCardInReviewReleasesOnRefusalOrCancel(t *testing.T) {
	expires := time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC)
	for _, status := range []string{"rejected", "cancelled"} {
		o := inReviewOrder(expires)
		o.Status = StatusFailed
		o.MP.Status = status
		o.MP.Attempts[0].Status = status
		wantHeld(t, status+", vencido", o, expires.Add(time.Hour), false)
		wantHeld(t, status+", ainda no prazo", o, expires.Add(-time.Hour), false)
		if stillCounts(o, expires.Add(time.Hour)) {
			t.Fatalf("%s: segue contando para a troca", status)
		}
	}
	// Recusado num pagamento e outro ainda em análise: o outro ainda pode cobrar.
	o := inReviewOrder(expires)
	o.Status = StatusFailed
	o.MP.Status = "rejected"
	o.MP.Attempts = append(o.MP.Attempts, PaymentAttempt{PaymentID: 78, Status: "rejected"})
	wantHeld(t, "um recusado e outro em análise", o, expires.Add(time.Hour), true)
}

// Na troca pelo pedido novo do mesmo comprador, o vencido em análise segue contando.
func TestExpiredCardInReviewStillCounts(t *testing.T) {
	expires := time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC)
	o := inReviewOrder(expires)
	if !stillCounts(o, expires.Add(time.Hour)) {
		t.Fatal("vencido em análise não conta")
	}
	if stillCounts(o, expires.Add(CardReviewHold)) {
		t.Fatal("no teto segue contando")
	}
}
