package orders

import (
	"testing"
	"time"
)

// G1431: ReservedExcept tira só as tentativas abertas que mine escolhe, como o
// CreateBeside. O pedido vencido não conta em nenhum dos dois.
func TestReservedExceptLeavesOutMine(t *testing.T) {
	s := testStore(t)
	add := func(o Order) Order {
		t.Helper()
		got, err := s.Create(func(map[string]int, []Order) (Order, error) { return o, nil })
		if err != nil {
			t.Fatal(err)
		}
		return got
	}
	mine := add(Order{Lines: []Line{{SKU: "a", Qty: 2}}})
	add(Order{Lines: []Line{{SKU: "a", Qty: 1}, {SKU: "b", Qty: 1}}})
	add(Order{Lines: []Line{{SKU: "a", Qty: 5}}, ExpiresAt: time.Now().Add(-time.Minute)})
	now := time.Now()

	all, err := s.ReservedExcept(now, func(Order) bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	if all["a"] != 3 || all["b"] != 1 {
		t.Fatalf("sem mine = %v, quer a:3 b:1", all)
	}
	if want, _ := s.Reserved(now); want["a"] != all["a"] || want["b"] != all["b"] {
		t.Fatalf("sem mine = %v, Reserved = %v", all, want)
	}
	others, err := s.ReservedExcept(now, func(o Order) bool { return o.ID == mine.ID })
	if err != nil {
		t.Fatal(err)
	}
	if others["a"] != 1 || others["b"] != 1 {
		t.Fatalf("sem o meu = %v, quer a:1 b:1", others)
	}
	// Só lê: o pedido trocado na conta continua pendente no arquivo.
	if got, _ := s.Get(mine.ID); got.Status != StatusPending {
		t.Fatalf("status gravado = %s", got.Status)
	}
}
