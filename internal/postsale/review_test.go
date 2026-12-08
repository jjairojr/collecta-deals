package postsale

import (
	"errors"
	"path/filepath"
	"testing"
	"time"

	"opdeals/internal/orders"
	"opdeals/internal/shipping"
)

func TestReviewTextIsTheApprovedText(t *testing.T) {
	want := "Oii Ana, tudo bem? Seu pedido chegou certinho? 💙\n" +
		"Se puder deixar uma avaliação pra gente no Google, ajuda demais a nossa loja: https://search.google.com/local/writereview?placeid=ChIJX--oWxLxXpMRphppk_hcU48 🩷"
	for _, name := range []string{"Ana Souza", "ANA SOUZA", "  ana  "} {
		if got := ReviewText(name); got != want {
			t.Fatalf("%q:\n%s", name, got)
		}
	}
	if got := ReviewText(""); got[:20] != "Oii, tudo bem? Seu p" {
		t.Fatalf("sem nome: %s", got)
	}
}

func TestReviewDueAt(t *testing.T) {
	posted := time.Date(2026, 11, 20, 10, 0, 0, 0, time.UTC)
	delivered := time.Date(2026, 11, 23, 15, 0, 0, 0, time.UTC)
	cases := []struct {
		name string
		o    orders.Order
		due  time.Time
		ok   bool
	}{
		{"entregue: 2 dias depois", orders.Order{Status: orders.StatusDelivered, ShippedAt: posted, DeliveredAt: delivered}, delivered.Add(48 * time.Hour), true},
		{"entregue marcado tarde: 10 dias da postagem", orders.Order{Status: orders.StatusDelivered, ShippedAt: posted, DeliveredAt: posted.Add(20 * 24 * time.Hour)}, posted.Add(10 * 24 * time.Hour), true},
		{"enviado sem entrega: 10 dias", orders.Order{Status: orders.StatusShipped, ShippedAt: posted}, posted.Add(10 * 24 * time.Hour), true},
		{"retirada: 2 dias da retirada", orders.Order{Status: orders.StatusDelivered, DeliveredAt: delivered, Shipping: orders.Shipping{ServiceID: shipping.PickupServiceID}}, delivered.Add(48 * time.Hour), true},
		{"retirada ainda não retirada", orders.Order{Status: orders.StatusShipped, ShippedAt: posted, Shipping: orders.Shipping{ServiceID: shipping.PickupServiceID}}, time.Time{}, false},
		{"juntar com outro pedido", orders.Order{Status: orders.StatusDelivered, DeliveredAt: delivered, Shipping: orders.Shipping{ServiceID: shipping.JoinServiceID}}, time.Time{}, false},
		{"pago, não enviado", orders.Order{Status: orders.StatusPaid}, time.Time{}, false},
		{"reembolsado", orders.Order{Status: orders.StatusRefunded, ShippedAt: posted, DeliveredAt: delivered}, time.Time{}, false},
	}
	for _, c := range cases {
		due, _, ok := ReviewDueAt(c.o)
		if ok != c.ok || !due.Equal(c.due) {
			t.Fatalf("%s: due=%v ok=%v", c.name, due, ok)
		}
	}
}

func TestReviewStoreOncePerPhone(t *testing.T) {
	s := NewReviewStore(filepath.Join(t.TempDir(), "reviews.json"))
	now := time.Date(2026, 12, 8, 10, 0, 0, 0, time.UTC)
	claim := func(a *ReviewAsk) error {
		if a.Busy(now) {
			return ErrReviewTaken
		}
		a.Status, a.ClaimedAt = ReviewClaimed, now
		return nil
	}
	if _, _, err := s.Update("6299990000", claim); err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.Update("6299990000", claim); !errors.Is(err, ErrReviewTaken) {
		t.Fatalf("segunda reserva: %v", err)
	}
	now = now.Add(ReviewLease + time.Minute)
	if _, _, err := s.Update("6299990000", claim); err != nil {
		t.Fatalf("reserva vencida volta: %v", err)
	}
	if _, _, err := s.Update("6299990000", func(a *ReviewAsk) error { a.Status = ReviewSent; return nil }); err != nil {
		t.Fatal(err)
	}
	now = now.AddDate(5, 0, 0)
	if _, _, err := s.Update("6299990000", claim); !errors.Is(err, ErrReviewTaken) {
		t.Fatalf("enviado vale para sempre: %v", err)
	}
	all, err := s.List()
	if err != nil || len(all) != 1 || all["6299990000"].Status != ReviewSent {
		t.Fatalf("%v %+v", err, all)
	}
}
