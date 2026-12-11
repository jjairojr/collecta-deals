package syncqueue

import (
	"errors"
	"path/filepath"
	"testing"
)

func newStore(t *testing.T) *Store {
	t.Helper()
	return NewStore(filepath.Join(t.TempDir(), "syncqueue.json"))
}

func TestAddStartsPendingAndListFilters(t *testing.T) {
	s := newStore(t)
	a, err := s.Add(Task{Game: "onepiece", TradeID: "t1", Name: "Nami", Target: TargetLiga, Action: ActionRemove, Qty: 2})
	if err != nil {
		t.Fatal(err)
	}
	if a.ID == "" || a.Status != StatusPending || a.CreatedAt.IsZero() {
		t.Fatalf("added = %+v", a)
	}
	if _, err := s.Add(Task{Game: "pokemon", TradeID: "t2", Name: "Pikachu", Target: TargetLiga, Action: ActionRemove, Qty: 1}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SetStatus(a.ID, StatusDone, ""); err != nil {
		t.Fatal(err)
	}
	pending, err := s.List(StatusPending)
	if err != nil {
		t.Fatal(err)
	}
	if len(pending) != 1 || pending[0].TradeID != "t2" {
		t.Fatalf("pending = %+v", pending)
	}
	all, err := s.List("")
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 2 {
		t.Fatalf("all = %d, want 2", len(all))
	}
}

func TestSetStatusTracksErrorAndDoneAt(t *testing.T) {
	s := newStore(t)
	a, err := s.Add(Task{TradeID: "t1", Target: TargetLiga, Action: ActionRemove, Qty: 1})
	if err != nil {
		t.Fatal(err)
	}
	failed, err := s.SetStatus(a.ID, StatusError, "oferta não achada")
	if err != nil {
		t.Fatal(err)
	}
	if failed.Status != StatusError || failed.Error != "oferta não achada" || !failed.DoneAt.IsZero() {
		t.Fatalf("failed = %+v", failed)
	}
	retried, err := s.SetStatus(a.ID, StatusPending, "")
	if err != nil {
		t.Fatal(err)
	}
	if retried.Status != StatusPending || retried.Error != "" {
		t.Fatalf("retried = %+v", retried)
	}
	done, err := s.SetStatus(a.ID, StatusDone, "")
	if err != nil {
		t.Fatal(err)
	}
	if done.Status != StatusDone || done.DoneAt.IsZero() {
		t.Fatalf("done = %+v", done)
	}
}

func TestSetStatusUnknownID(t *testing.T) {
	s := newStore(t)
	if _, err := s.SetStatus("nope", StatusDone, ""); !errors.Is(err, ErrNotFound) {
		t.Fatalf("err = %v, want ErrNotFound", err)
	}
}

func TestSetStatusRejectsUnknownStatus(t *testing.T) {
	s := newStore(t)
	a, err := s.Add(Task{TradeID: "t1", Target: TargetLiga, Action: ActionRemove, Qty: 1})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.SetStatus(a.ID, "weird", ""); err == nil {
		t.Fatal("unknown status accepted")
	}
}

func TestReduceOpenTakesUnitsAndClosesWhatIsLeftEmpty(t *testing.T) {
	s := newStore(t)
	add := func(trade, action string, qty int) Task {
		task, err := s.Add(Task{Game: "onepiece", TradeID: trade, Name: "Nami", Target: TargetLiga, Action: action, Qty: qty, Reason: "venda"})
		if err != nil {
			t.Fatal(err)
		}
		return task
	}
	done := add("t1", ActionRemove, 5)
	if _, err := s.SetStatus(done.ID, StatusDone, ""); err != nil {
		t.Fatal(err)
	}
	failed := add("t1", ActionRemove, 3)
	if _, err := s.SetStatus(failed.ID, StatusError, "caiu"); err != nil {
		t.Fatal(err)
	}
	add("t1", ActionRestore, 2)
	add("t2", ActionRemove, 2)

	for _, step := range []struct{ ask, got, left int }{{1, 1, 2}, {5, 2, 0}, {1, 0, 0}} {
		n, err := s.ReduceOpen("t1", ActionRemove, step.ask, "menos")
		if err != nil || n != step.got {
			t.Fatalf("ReduceOpen(%d) = %d, %v, want %d", step.ask, n, err, step.got)
		}
		all, err := s.List("")
		if err != nil {
			t.Fatal(err)
		}
		open := map[string]int{}
		for _, task := range all {
			if task.ID == done.ID && task.Qty != 5 {
				t.Fatalf("mexeu numa pendência feita: %+v", task)
			}
			if task.Status != StatusDone {
				open[task.TradeID+task.Action] += task.Qty
			}
		}
		if open["t1"+ActionRemove] != step.left || open["t1"+ActionRestore] != 2 || open["t2"+ActionRemove] != 2 {
			t.Fatalf("depois de %d: %v", step.ask, open)
		}
	}
}
