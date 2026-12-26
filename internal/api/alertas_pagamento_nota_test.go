package api

import (
	"testing"

	"opdeals/internal/orders"
)

// noteOnce não repete a nota e não confunde um pagamento com outro de número mais longo.
func TestAlertaNoteOnce(t *testing.T) {
	for _, tc := range []struct {
		notes, note string
		wrote       bool
		want        string
	}{
		{"", "pagamento duplicado 12", true, "pagamento duplicado 12"},
		{"pagamento duplicado 12", "pagamento duplicado 12", false, "pagamento duplicado 12"},
		{"x; pagamento duplicado 12; y", "pagamento duplicado 12", false, "x; pagamento duplicado 12; y"},
		{"pagamento duplicado 123", "pagamento duplicado 12", true, "pagamento duplicado 123; pagamento duplicado 12"},
		{"pagamento duplicado 123; pagamento duplicado 12", "pagamento duplicado 12", false, "pagamento duplicado 123; pagamento duplicado 12"},
	} {
		o := orders.Order{Notes: tc.notes}
		if got := noteOnce(&o, tc.note); got != tc.wrote || o.Notes != tc.want {
			t.Errorf("noteOnce(%q, %q) = %v, %q", tc.notes, tc.note, got, o.Notes)
		}
	}
	if shortRef("curta") != "curta" || len([]rune(shortRef(string(make([]rune, 60))))) != 41 {
		t.Error("shortRef")
	}
}
