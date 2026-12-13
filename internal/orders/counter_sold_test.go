package orders

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

// Pedido gravado antes do lote 151 não tem counterSoldAt e precisa ler igual.
func TestCounterSoldOldFileReads(t *testing.T) {
	old := `{"id":"a","number":7,"status":"pending","notes":"cliente pediu embalagem",` +
		`"createdAt":"2026-12-10T10:00:00Z","updatedAt":"2026-12-10T10:00:00Z","expiresAt":"2026-12-10T12:00:00Z"}`
	var o Order
	if err := json.Unmarshal([]byte(old), &o); err != nil {
		t.Fatal(err)
	}
	if !o.CounterSoldAt.IsZero() || o.Notes != "cliente pediu embalagem" {
		t.Fatalf("pedido antigo = %+v", o)
	}
	out, err := json.Marshal(o)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(out), "counterSoldAt") {
		t.Fatalf("pedido sem marca gravou o campo: %s", out)
	}
}

func TestMarkCounterSoldOnceAndRoundTrip(t *testing.T) {
	now := time.Date(2026, 12, 13, 9, 0, 0, 0, time.UTC)
	o := Order{ID: "a", Notes: "cliente pediu embalagem"}
	o.MarkCounterSold(now)
	o.MarkCounterSold(now.Add(time.Hour))
	if !o.CounterSoldAt.Equal(now) {
		t.Fatalf("CounterSoldAt = %v, quero a primeira marca", o.CounterSoldAt)
	}
	if o.Notes != "cliente pediu embalagem; "+CounterSoldNote {
		t.Fatalf("notas = %q", o.Notes)
	}
	raw, err := json.Marshal(o)
	if err != nil {
		t.Fatal(err)
	}
	var back Order
	if err := json.Unmarshal(raw, &back); err != nil {
		t.Fatal(err)
	}
	if !back.CounterSoldAt.Equal(now) || back.Notes != o.Notes {
		t.Fatalf("ida e volta = %+v", back)
	}
}

func TestClearCounterSoldKeepsOtherNotes(t *testing.T) {
	now := time.Date(2026, 12, 13, 9, 0, 0, 0, time.UTC)
	cases := map[string]string{
		"":                        "",
		"cliente pediu embalagem": "cliente pediu embalagem",
		"a; b":                    "a; b",
	}
	for before, want := range cases {
		o := Order{Notes: before}
		o.MarkCounterSold(now)
		if !o.ClearCounterSold() {
			t.Fatalf("%q: devia ter marca", before)
		}
		if !o.CounterSoldAt.IsZero() || o.Notes != want {
			t.Fatalf("%q: depois = marca %v notas %q", before, o.CounterSoldAt, o.Notes)
		}
		if o.ClearCounterSold() {
			t.Fatalf("%q: sem marca não muda nada", before)
		}
	}
}
