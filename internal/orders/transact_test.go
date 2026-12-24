package orders

import (
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"
)

// Testes diretos do Store.TransactWith (G917): é nele que o Transact, o Update e a
// consulta de pagamentos se apoiam. O que fn faz no pedido é gravado de uma vez; os
// outros pedidos chegam como cópia, lidos na mesma trava; erro não grava nada.

func transactTrio(t *testing.T) (*Store, []Order) {
	t.Helper()
	s := testStore(t)
	out := make([]Order, 0, 3)
	for _, note := range []string{"a", "b", "c"} {
		o, err := s.Create(func(map[string]int, []Order) (Order, error) { return Order{Notes: note}, nil })
		if err != nil {
			t.Fatal(err)
		}
		out = append(out, o)
	}
	return s, out
}

func storedBytes(t *testing.T, s *Store) []byte {
	t.Helper()
	body, err := os.ReadFile(s.path)
	if err != nil {
		t.Fatal(err)
	}
	return body
}

func TestTransactWithGivesOthersAsCopies(t *testing.T) {
	s, trio := transactTrio(t)
	if _, err := s.Update(trio[0].ID, func(o *Order) { o.Notes = "a2" }); err != nil {
		t.Fatal(err)
	}
	calls := 0
	got, err := s.TransactWith(trio[1].ID, func(o *Order, others []Order) error {
		calls++
		if o.ID != trio[1].ID || o.Notes != "b" {
			t.Fatalf("pedido = %s %q", o.ID, o.Notes)
		}
		ids := make([]string, 0, len(others))
		notes := make([]string, 0, len(others))
		for _, x := range others {
			ids = append(ids, x.ID)
			notes = append(notes, x.Notes)
		}
		want := []string{trio[0].ID, trio[2].ID}
		sort.Strings(ids)
		sort.Strings(want)
		sort.Strings(notes)
		if strings.Join(ids, ",") != strings.Join(want, ",") || strings.Join(notes, ",") != "a2,c" {
			t.Fatalf("outros = %v %v, quer %v [a2 c]", ids, notes, want)
		}
		for i := range others {
			others[i].Notes = "mexido"
			others[i].Status = StatusPaid
		}
		o.Notes = "b2"
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if calls != 1 {
		t.Fatalf("fn chamada %d vezes", calls)
	}
	if got.ID != trio[1].ID || got.Notes != "b2" {
		t.Fatalf("devolvido = %s %q", got.ID, got.Notes)
	}
	for id, want := range map[string]string{trio[0].ID: "a2", trio[1].ID: "b2", trio[2].ID: "c"} {
		x, err := s.Get(id)
		if err != nil {
			t.Fatal(err)
		}
		if x.Notes != want || (id != trio[1].ID && x.Status != StatusPending) {
			t.Fatalf("gravado %s = %q %s, quer %q", id, x.Notes, x.Status, want)
		}
	}
	all, err := s.List()
	if err != nil || len(all) != 3 {
		t.Fatalf("lista = %d %v", len(all), err)
	}
}

// fn não troca o ID do pedido, e o UpdatedAt sempre anda para a hora da gravação,
// mesmo que fn tente pôr outro.
func TestTransactWithKeepsIDAndMovesUpdatedAt(t *testing.T) {
	s, trio := transactTrio(t)
	before := trio[1]
	time.Sleep(2 * time.Millisecond)
	past := before.UpdatedAt.Add(-time.Hour)
	start := time.Now()
	got, err := s.TransactWith(before.ID, func(o *Order, _ []Order) error {
		o.ID = "outro"
		o.UpdatedAt = past
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	end := time.Now()
	stored, err := s.Get(before.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.ID != before.ID || stored.ID != before.ID {
		t.Fatalf("ID = %s / %s, quer %s", got.ID, stored.ID, before.ID)
	}
	if _, err := s.Get("outro"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("ID trocado gravado: %v", err)
	}
	for _, at := range []time.Time{got.UpdatedAt, stored.UpdatedAt} {
		if at.Before(start) || at.After(end) || !at.After(before.UpdatedAt) {
			t.Fatalf("UpdatedAt = %v, quer entre %v e %v", at, start, end)
		}
	}
	if !got.UpdatedAt.Equal(stored.UpdatedAt) || !stored.CreatedAt.Equal(before.CreatedAt) {
		t.Fatalf("devolvido %v, gravado %v, criado %v", got.UpdatedAt, stored.UpdatedAt, stored.CreatedAt)
	}
}

// Transact e Update passam pelo TransactWith: também andam o UpdatedAt.
func TestTransactAndUpdateMoveUpdatedAt(t *testing.T) {
	s, trio := transactTrio(t)
	time.Sleep(2 * time.Millisecond)
	moved, err := s.Transact(trio[0].ID, func(*Order) error { return nil })
	if err != nil || !moved.UpdatedAt.After(trio[0].UpdatedAt) {
		t.Fatalf("Transact: %v %v", moved.UpdatedAt, err)
	}
	time.Sleep(2 * time.Millisecond)
	upd, err := s.Update(trio[0].ID, func(o *Order) { o.Notes = "u" })
	if err != nil || !upd.UpdatedAt.After(moved.UpdatedAt) || upd.Notes != "u" {
		t.Fatalf("Update: %v %q %v", upd.UpdatedAt, upd.Notes, err)
	}
}

// Erro de fn: nada é gravado, nem o que fn mudou no pedido ou nos outros.
func TestTransactWithErrorWritesNothing(t *testing.T) {
	s, trio := transactTrio(t)
	before := storedBytes(t, s)
	want := errors.New("recusado")
	got, err := s.TransactWith(trio[1].ID, func(o *Order, others []Order) error {
		o.Status = StatusPaid
		o.Notes = "mudou"
		others[0].Notes = "mudou"
		return want
	})
	if !errors.Is(err, want) {
		t.Fatalf("err = %v", err)
	}
	if got.ID != "" {
		t.Fatalf("devolvido = %+v", got)
	}
	if after := storedBytes(t, s); string(after) != string(before) {
		t.Fatalf("arquivo mudou depois do erro")
	}
}

// Pedido que não existe: ErrNotFound, fn não roda e nada é gravado.
func TestTransactWithMissingDoesNotCallFn(t *testing.T) {
	s, _ := transactTrio(t)
	before := storedBytes(t, s)
	called := false
	if _, err := s.TransactWith("missing", func(*Order, []Order) error {
		called = true
		return nil
	}); !errors.Is(err, ErrNotFound) {
		t.Fatalf("err = %v", err)
	}
	if called {
		t.Fatal("fn rodou para pedido que não existe")
	}
	if after := storedBytes(t, s); string(after) != string(before) {
		t.Fatalf("arquivo mudou")
	}
}

// Gravação que falha devolve o erro e o pedido segue como estava.
func TestTransactWithPersistErrorKeepsStored(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("como root a pasta sem escrita ainda grava")
	}
	s, trio := transactTrio(t)
	dir := filepath.Dir(s.path)
	if err := os.Chmod(dir, 0o500); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chmod(dir, 0o755) })
	got, err := s.TransactWith(trio[1].ID, func(o *Order, _ []Order) error {
		o.Notes = "mudou"
		return nil
	})
	if err == nil || got.ID != "" {
		t.Fatalf("gravação sem escrita: %+v %v", got, err)
	}
	if err := os.Chmod(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	stored, err := s.Get(trio[1].ID)
	if err != nil || stored.Notes != "b" || !stored.UpdatedAt.Equal(trio[1].UpdatedAt) {
		t.Fatalf("gravado = %q %v %v", stored.Notes, stored.UpdatedAt, err)
	}
}

// Duas chamadas ao mesmo tempo não perdem gravação: a trava cobre ler, mudar e gravar.
func TestTransactWithConcurrentKeepsEveryWrite(t *testing.T) {
	s, trio := transactTrio(t)
	const n = 40
	var wg sync.WaitGroup
	errs := make(chan error, n)
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := s.TransactWith(trio[i%3].ID, func(o *Order, _ []Order) error {
				o.Notes += "+"
				return nil
			})
			errs <- err
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	total := 0
	for _, o := range trio {
		x, err := s.Get(o.ID)
		if err != nil {
			t.Fatal(err)
		}
		total += strings.Count(x.Notes, "+")
	}
	if total != n {
		t.Fatalf("gravações = %d, quer %d", total, n)
	}
}
