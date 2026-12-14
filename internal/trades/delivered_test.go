package trades

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// Lote 177: deliveredAt é gravado pelo servidor quando o lote vira entregue.

func TestDeliveredAtOnAdd(t *testing.T) {
	st := NewStore(filepath.Join(t.TempDir(), "trades.json"), nil)
	fake := time.Date(2020, 1, 1, 0, 0, 0, 0, time.UTC)
	got, err := st.Add(Trade{Name: "Luffy", Number: "OP01-001", Qty: 1, Delivered: true, DeliveredAt: fake})
	if err != nil {
		t.Fatal(err)
	}
	if !got.DeliveredAt.Equal(got.CreatedAt) {
		t.Fatalf("criado entregue: deliveredAt %s, createdAt %s", got.DeliveredAt, got.CreatedAt)
	}
	pending, err := st.Add(Trade{Name: "Zoro", Number: "OP01-025", Qty: 1, DeliveredAt: fake})
	if err != nil {
		t.Fatal(err)
	}
	if !pending.DeliveredAt.IsZero() {
		t.Fatalf("lote não entregue com deliveredAt %s", pending.DeliveredAt)
	}
}

func TestDeliveredAtOnUpdate(t *testing.T) {
	st := NewStore(filepath.Join(t.TempDir(), "trades.json"), nil)
	lot, err := st.Add(Trade{Name: "Zoro", Number: "OP01-025", Qty: 1})
	if err != nil {
		t.Fatal(err)
	}
	fake := time.Date(2020, 1, 1, 0, 0, 0, 0, time.UTC)

	// Edição sem mudar a entrega não grava data, nem a que vier no corpo.
	same, _ := st.Update(lot.ID, func(x *Trade) { x.Notes = "x"; x.DeliveredAt = fake })
	if !same.DeliveredAt.IsZero() {
		t.Fatalf("não entregue ganhou data: %s", same.DeliveredAt)
	}

	before := time.Now()
	arrived, _ := st.Update(lot.ID, func(x *Trade) { x.Delivered = true; x.DeliveredAt = fake })
	if arrived.DeliveredAt.Before(before) {
		t.Fatalf("chegada: deliveredAt %s, devia ser agora", arrived.DeliveredAt)
	}

	// Outra edição mantém a data da chegada.
	again, _ := st.Update(lot.ID, func(x *Trade) { x.AskBRL = 10; x.DeliveredAt = fake })
	if !again.DeliveredAt.Equal(arrived.DeliveredAt) {
		t.Fatalf("edição mudou a chegada: %s -> %s", arrived.DeliveredAt, again.DeliveredAt)
	}

	// Desmarcar apaga.
	undone, _ := st.Update(lot.ID, func(x *Trade) { x.Delivered = false })
	if !undone.DeliveredAt.IsZero() {
		t.Fatalf("desmarcado com deliveredAt %s", undone.DeliveredAt)
	}
}

// Lote entregue antes do campo existir continua sem data depois de editado:
// conta como antigo.
func TestDeliveredAtLegacyStaysEmpty(t *testing.T) {
	st := NewStore(filepath.Join(t.TempDir(), "trades.json"), nil)
	old := time.Now().Add(-90 * 24 * time.Hour)
	if err := st.Append([]Trade{{ID: "old", Name: "Nami", Number: "OP01-016", Qty: 1, Delivered: true, Status: "holding", CreatedAt: old, UpdatedAt: old}}); err != nil {
		t.Fatal(err)
	}
	got, err := st.Update("old", func(x *Trade) { x.AskBRL = 5 })
	if err != nil {
		t.Fatal(err)
	}
	if !got.DeliveredAt.IsZero() {
		t.Fatalf("lote antigo ganhou deliveredAt %s", got.DeliveredAt)
	}
}

func TestDeliveredAtOnMerge(t *testing.T) {
	now := time.Now()
	early, late := now.Add(-5*time.Hour), now.Add(-1*time.Hour)
	lot := func(id string, delivered bool, at time.Time) Trade {
		return Trade{ID: id, Name: "Luffy", Number: "OP01-001", Qty: 1, Delivered: delivered, DeliveredAt: at, Status: "holding", CreatedAt: now, UpdatedAt: now}
	}
	cases := []struct {
		name  string
		parts []Trade
		want  time.Time
	}{
		{"fica a entrega mais antiga", []Trade{lot("a", true, late), lot("b", true, early)}, early},
		{"parte sem data conta como antiga", []Trade{lot("a", true, late), lot("b", true, time.Time{})}, time.Time{}},
		{"parte não entregue: lote não entregue", []Trade{lot("a", true, late), lot("b", false, time.Time{})}, time.Time{}},
	}
	for _, c := range cases {
		st := NewStore(filepath.Join(t.TempDir(), "trades.json"), nil)
		if err := st.Append(c.parts); err != nil {
			t.Fatal(err)
		}
		got, err := st.Merge([]string{"a", "b"})
		if err != nil {
			t.Fatal(err)
		}
		if !got.DeliveredAt.Equal(c.want) {
			t.Errorf("%s: deliveredAt %s, want %s", c.name, got.DeliveredAt, c.want)
		}
	}
}

func TestDeliveredAtOnOpen(t *testing.T) {
	st := NewStore(filepath.Join(t.TempDir(), "trades.json"), nil)
	at := time.Now().Add(-72 * time.Hour)
	box := Trade{ID: "box", Kind: "sealed", Name: "Caixa", Number: "OP01-BOX", Qty: 1, BuyBRL: 240, Delivered: true, DeliveredAt: at, Status: "holding", CreatedAt: at, UpdatedAt: at}
	if err := st.Append([]Trade{box}); err != nil {
		t.Fatal(err)
	}
	child, err := st.Open("box", 1, 24, Trade{Kind: "sealed", Name: "Booster", Number: "OP01-BST"})
	if err != nil {
		t.Fatal(err)
	}
	if !child.DeliveredAt.Equal(at) {
		t.Fatalf("booster aberto: deliveredAt %s, want a da caixa %s", child.DeliveredAt, at)
	}
}

// Arquivo antigo, sem deliveredAt, continua lido; salvar não grava o campo vazio.
func TestOldTradesFileWithoutDeliveredAt(t *testing.T) {
	path := filepath.Join(t.TempDir(), "trades.json")
	old := `[{"id":"a","number":"OP01-001","name":"Luffy","set":"OP01","qty":1,"buyBRL":10,"shippingBRL":0,"delivered":true,"status":"holding","createdAt":"2026-10-01T10:00:00Z","updatedAt":"2026-10-01T10:00:00Z"},
{"id":"b","number":"OP01-025","name":"Zoro","set":"OP01","qty":1,"buyBRL":10,"shippingBRL":0,"status":"holding","createdAt":"2026-10-01T10:00:00Z","updatedAt":"2026-10-01T10:00:00Z"}]`
	if err := os.WriteFile(path, []byte(old), 0o600); err != nil {
		t.Fatal(err)
	}
	st := NewStore(path, nil)
	all, err := st.List()
	if err != nil || len(all) != 2 {
		t.Fatalf("list: %v %d", err, len(all))
	}
	for _, x := range all {
		if !x.DeliveredAt.IsZero() {
			t.Fatalf("%s: deliveredAt %s", x.ID, x.DeliveredAt)
		}
	}
	if _, err := st.Update("a", func(x *Trade) { x.AskBRL = 20 }); err != nil {
		t.Fatal(err)
	}
	body, _ := os.ReadFile(path)
	if strings.Contains(string(body), "deliveredAt") {
		t.Fatalf("arquivo ganhou deliveredAt vazio: %s", body)
	}
}
