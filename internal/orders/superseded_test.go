package orders

import (
	"os"
	"strings"
	"testing"
)

// G497 (lote 172): pedido gravado antes do campo supersededBy abre sem erro e com o
// campo 0; pedido que não foi trocado não grava a chave no arquivo.
func TestSupersededByOldFileAndDefault(t *testing.T) {
	s := testStore(t)
	old := `[{"id":"antigo","number":7,"status":"cancelled","lines":[],"buyer":{"name":"Ana Souza","cpf":"1"},` +
		`"address":{},"shipping":{},"totals":{},"mp":{},"notes":"substituído por uma nova tentativa do mesmo comprador",` +
		`"createdAt":"2026-12-01T10:00:00Z","updatedAt":"2026-12-01T10:00:00Z","expiresAt":"2026-12-01T12:00:00Z"}]`
	if err := os.WriteFile(s.path, []byte(old), 0o644); err != nil {
		t.Fatal(err)
	}
	got, err := s.Get("antigo")
	if err != nil {
		t.Fatalf("pedido antigo não abriu: %v", err)
	}
	if got.SupersededBy != 0 || got.ReplacedBy != 0 || got.Status != StatusCancelled || got.Number != 7 {
		t.Fatalf("pedido antigo = %+v", got)
	}

	// Pedido de outro comprador: o antigo não muda e ninguém ganha o campo.
	_, cancelled, err := s.CreateReplacing(func(o Order) bool { return o.Buyer.CPF == "2" }, "trocado", func(map[string]int, []Order) (Order, error) {
		return Order{Buyer: Buyer{CPF: "3"}}, nil
	})
	if err != nil || len(cancelled) != 0 {
		t.Fatalf("canceladas %d, %v", len(cancelled), err)
	}
	body, err := os.ReadFile(s.path)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(body), "supersededBy") {
		t.Fatalf("pedido não trocado gravou supersededBy: %s", body)
	}
	all, err := s.List()
	if err != nil || len(all) != 2 {
		t.Fatalf("lista = %d %v", len(all), err)
	}
	for _, e := range all {
		if e.SupersededBy != 0 {
			t.Fatalf("pedido #%d trocado pelo #%d", e.Number, e.SupersededBy)
		}
	}
}

// Duas tentativas abertas do mesmo comprador: as duas apontam para o mesmo pedido novo.
func TestSupersededByMarksEveryReplacedAttempt(t *testing.T) {
	s := testStore(t)
	mine := func(o Order) bool { return o.Buyer.CPF == "1" }
	var ids []string
	for i := 0; i < 2; i++ {
		o, err := s.Create(func(map[string]int, []Order) (Order, error) {
			return Order{Buyer: Buyer{CPF: "1"}}, nil
		})
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, o.ID)
	}
	n, cancelled, err := s.CreateReplacing(mine, "trocado", func(map[string]int, []Order) (Order, error) {
		return Order{Buyer: Buyer{CPF: "1"}}, nil
	})
	if err != nil || n.Number != 3 || len(cancelled) != 2 {
		t.Fatalf("novo #%d, canceladas %d, %v", n.Number, len(cancelled), err)
	}
	for _, id := range ids {
		got, _ := s.Get(id)
		if got.Status != StatusCancelled || got.SupersededBy != 3 || got.Notes != "trocado, o pedido #3" {
			t.Fatalf("tentativa %s = %s, #%d, %q", id, got.Status, got.SupersededBy, got.Notes)
		}
	}
}
