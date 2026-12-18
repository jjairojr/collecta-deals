package cofre

import (
	"slices"
	"testing"
	"time"

	"opdeals/internal/orders"
)

func on() Config {
	c := Default
	c.Enabled = true
	return c
}

func TestDefaultIsOffWithJairoDecisions(t *testing.T) {
	d := Default
	if d.Enabled {
		t.Fatal("o cofre sai desligado")
	}
	if d.KeepDays != 60 || len(d.WarnDays) != 2 || d.WarnDays[0] != 45 || d.WarnDays[1] != 55 || d.MinOrderBRL != 0 || !d.Sealed {
		t.Fatalf("Default = %+v", d)
	}
	if d.Offer("u1", []orders.Line{{Kind: "single"}}, 500) {
		t.Fatal("desligado não oferece")
	}
}

func TestOfferSinglesAndSealed(t *testing.T) {
	c := on()
	single := orders.Line{Kind: "single", Qty: 1}
	old := orders.Line{Kind: "", Qty: 1}
	sealed := orders.Line{Kind: "sealed", Qty: 1}
	acc := orders.Line{Kind: "accessory", Qty: 1}
	cases := []struct {
		name  string
		uid   string
		lines []orders.Line
		want  bool
	}{
		{"só cartas", "u1", []orders.Line{single, old}, true},
		{"só selado", "u1", []orders.Line{sealed}, true},
		{"misto", "u1", []orders.Line{single, sealed}, true},
		{"com acessório", "u1", []orders.Line{single, acc}, false},
		{"sem login", "", []orders.Line{single}, false},
		{"carrinho vazio", "u1", nil, false},
	}
	for _, tc := range cases {
		if got := c.Offer(tc.uid, tc.lines, 10); got != tc.want {
			t.Errorf("%s: Offer = %v, quer %v", tc.name, got, tc.want)
		}
	}
	c.Sealed = false
	if c.Offer("u1", []orders.Line{single, sealed}, 10) {
		t.Fatal("Sealed false: selado não entra")
	}
}

func TestKindsAreWhatFits(t *testing.T) {
	c := on()
	if got := c.Kinds(); !slices.Equal(got, []string{"single", "sealed"}) {
		t.Fatalf("Kinds = %v, quer [single sealed]", got)
	}
	for _, kind := range []string{"", "single", "sealed", "accessory", "outro"} {
		want := kind == "" || slices.Contains(c.Kinds(), kind)
		if got := c.Fits(orders.Line{Kind: kind}); got != want {
			t.Errorf("Fits(%q) = %v, Kinds = %v", kind, got, c.Kinds())
		}
	}
	c.Sealed = false
	if got := c.Kinds(); !slices.Equal(got, []string{"single"}) {
		t.Fatalf("Sealed false: Kinds = %v, quer [single]", got)
	}
	if c.Fits(orders.Line{Kind: "sealed"}) {
		t.Fatal("Sealed false: selado não cabe")
	}
}

func TestMinimumPerPurchase(t *testing.T) {
	c := on()
	if !c.Offer("u1", []orders.Line{{Kind: "single"}}, 0.5) {
		t.Fatal("mínimo 0 aceita qualquer valor")
	}
	c.MinOrderBRL = 25
	if c.Offer("u1", []orders.Line{{Kind: "single"}}, 24.99) {
		t.Fatal("R$ 24,99 fica abaixo do mínimo de R$ 25")
	}
	if !c.Offer("u1", []orders.Line{{Kind: "single"}}, 25) {
		t.Fatal("R$ 25 alcança o mínimo")
	}
}

func TestDeadlineAndWarnings(t *testing.T) {
	c := on()
	paid := time.Date(2026, 12, 1, 15, 0, 0, 0, time.UTC)
	until := c.Until(paid)
	if !until.Equal(paid.AddDate(0, 0, 60)) {
		t.Fatalf("Until = %v", until)
	}
	day := func(n int) time.Time { return paid.Add(time.Duration(n)*24*time.Hour + time.Hour) }
	for _, tc := range []struct{ days, warn int }{{0, 0}, {44, 0}, {45, 45}, {54, 45}, {55, 55}, {70, 55}} {
		if got := c.Warning(paid, day(tc.days)); got != tc.warn {
			t.Errorf("dia %d: aviso %d, quer %d", tc.days, got, tc.warn)
		}
		if got := DaysKept(paid, day(tc.days)); got != tc.days {
			t.Errorf("DaysKept dia %d = %d", tc.days, got)
		}
	}
	if Overdue(until, day(59)) || Overdue(until, until) || !Overdue(until, day(61)) {
		t.Fatal("vencido só depois da data limite")
	}
	if Overdue(time.Time{}, day(100)) {
		t.Fatal("sem data limite não vence")
	}
}
