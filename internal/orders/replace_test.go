package orders

import (
	"errors"
	"testing"
)

// Pedido novo recusado não cancela as tentativas anteriores (G478).
func TestCreateReplacingRefusedKeepsPrevious(t *testing.T) {
	s := testStore(t)
	first, err := s.Create(func(map[string]int, []Order) (Order, error) {
		return Order{Lines: []Line{{SKU: "a", Qty: 2}}, Buyer: Buyer{CPF: "1"}}, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	mine := func(o Order) bool { return o.Buyer.CPF == "1" }
	refused := errors.New("sem estoque")
	_, cancelled, err := s.CreateReplacing(mine, "trocado", func(reserved map[string]int, existing []Order) (Order, error) {
		if reserved["a"] != 0 || existing[0].Status != StatusCancelled {
			t.Fatalf("o build precisa ver a tentativa anterior cancelada: %v %+v", reserved, existing[0])
		}
		return Order{}, refused
	})
	if !errors.Is(err, refused) || cancelled != nil {
		t.Fatalf("err = %v, canceladas = %v", err, cancelled)
	}
	got, _ := s.Get(first.ID)
	if got.Status != StatusPending || got.Notes != "" || got.SupersededBy != 0 {
		t.Fatalf("tentativa anterior = %+v", got)
	}

	second, cancelled, err := s.CreateReplacing(mine, "trocado", func(map[string]int, []Order) (Order, error) {
		return Order{Lines: []Line{{SKU: "a", Qty: 1}}, Buyer: Buyer{CPF: "1"}}, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(cancelled) != 1 || cancelled[0].ID != first.ID || cancelled[0].Status != StatusCancelled || cancelled[0].SupersededBy != 2 {
		t.Fatalf("canceladas = %+v", cancelled)
	}
	got, _ = s.Get(first.ID)
	// G497: o trocado guarda o número do pedido novo, no campo e na nota.
	if got.Status != StatusCancelled || got.Notes != "trocado, o pedido #2" || got.SupersededBy != 2 || second.Number != 2 || second.SupersededBy != 0 {
		t.Fatalf("anterior = %+v, novo = %+v", got, second)
	}
}
