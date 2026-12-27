package api

import (
	"fmt"
	"net/http"
	"sort"
	"testing"

	"opdeals/internal/syncqueue"
	"opdeals/internal/trades"
)

// sellOnce vende 1 unidade fora da Liga e devolve o id da venda nova.
func sellOnce(t *testing.T, s *Server, op *trades.Store, lotID string) string {
	t.Helper()
	before := ledgerTrades(t, op)
	if rec := sellTrade(t, s, lotID, `{"qty":1,"sellPrice":150,"buyer":"Fulano","channel":"balcao"}`); rec.Code != http.StatusOK {
		t.Fatalf("sell = %d: %s", rec.Code, rec.Body.String())
	}
	for id, tr := range ledgerTrades(t, op) {
		if _, ok := before[id]; !ok && tr.Status == "sold" {
			return id
		}
	}
	t.Fatal("no new sale")
	return ""
}

// ligaTasksOf são as tarefas da Liga de uma venda, como ação/qtd/situação, em ordem.
func ligaTasksOf(t *testing.T, s *Server, saleID string) []string {
	t.Helper()
	all, err := s.SyncQueue.List("")
	if err != nil {
		t.Fatal(err)
	}
	var out []string
	for _, task := range all {
		if task.TradeID == saleID && task.Target == syncqueue.TargetLiga {
			out = append(out, fmt.Sprintf("%s/%d/%s", task.Action, task.Qty, task.Status))
		}
	}
	sort.Strings(out)
	return out
}

// A mesma venda lançada 2 vezes: o lote de 3 fica com 1 no painel, e a fila manda tirar 2 da Liga.
func duplicatedSale(t *testing.T) (s *Server, op *trades.Store, lotID, real, dup string) {
	t.Helper()
	s, op = queueServer(t)
	lotID = createTrade(t, s, "onepiece", ligaItem).ID
	real = sellOnce(t, s, op, lotID)
	dup = sellOnce(t, s, op, lotID)
	return s, op, lotID, real, dup
}

// "duplicada" não devolve ao estoque do painel, então também não devolve à Liga:
// a Liga espelha o painel. Com a tarefa de remover ainda aberta, ela fica aberta.
func TestCancelDuplicateLigaTaskOpenStays(t *testing.T) {
	s, op, lotID, real, dup := duplicatedSale(t)
	before := queueShape(t, s)
	if rec := cancelSale(t, s, dup, `{"option":"duplicada","reason":"Lançamento duplicado"}`); rec.Code != http.StatusOK {
		t.Fatalf("cancel = %d: %s", rec.Code, rec.Body.String())
	}
	if got := ledgerTrades(t, op)[lotID].Qty; got != 1 {
		t.Fatalf("panel lot = %d, want 1", got)
	}
	if got := queueShape(t, s); len(got) != len(before) || got[0] != before[0] || got[1] != before[1] {
		t.Fatalf("queue %v -> %v", before, got)
	}
	if got := ligaTasksOf(t, s, dup); len(got) != 1 || got[0] != "remove/1/pending" {
		t.Fatalf("liga tasks of dup = %v", got)
	}
	if got := ligaTasksOf(t, s, real); len(got) != 1 || got[0] != "remove/1/pending" {
		t.Fatalf("liga tasks of real = %v", got)
	}
}

// Com a tarefa já feita (o robô já tirou da Liga), "duplicada" não põe devolução:
// painel e Liga ficam com 1.
func TestCancelDuplicateLigaTaskDoneStays(t *testing.T) {
	s, op, lotID, _, dup := duplicatedSale(t)
	ligaRemovalDone(t, s)
	if rec := cancelSale(t, s, dup, `{"option":"duplicada","reason":"Lançamento duplicado"}`); rec.Code != http.StatusOK {
		t.Fatalf("cancel = %d: %s", rec.Code, rec.Body.String())
	}
	if got := ledgerTrades(t, op)[lotID].Qty; got != 1 {
		t.Fatalf("panel lot = %d, want 1", got)
	}
	if got := ligaTasksOf(t, s, dup); len(got) != 1 || got[0] != "remove/1/done" {
		t.Fatalf("liga tasks of dup = %v", got)
	}
	if got := pendingTasks(t, s); len(got) != 0 {
		t.Fatalf("pending = %+v", got)
	}
}

// Quando a duplicada tirou unidade do estoque, a opção certa é "devolver": o
// painel volta a 2 e a Liga acompanha, nos dois casos da tarefa.
func TestCancelRestockFixesLigaForDuplicate(t *testing.T) {
	s, op, lotID, _, dup := duplicatedSale(t)
	if rec := cancelSale(t, s, dup, `{"option":"devolver","reason":"Lançamento duplicado"}`); rec.Code != http.StatusOK {
		t.Fatalf("cancel open = %d: %s", rec.Code, rec.Body.String())
	}
	if got := ledgerTrades(t, op)[lotID].Qty; got != 2 {
		t.Fatalf("panel lot = %d, want 2", got)
	}
	if got := ligaTasksOf(t, s, dup); len(got) != 1 || got[0] != "remove/1/done" {
		t.Fatalf("open removal of dup not cancelled: %v", got)
	}

	s, op, lotID, _, dup = duplicatedSale(t)
	ligaRemovalDone(t, s)
	if rec := cancelSale(t, s, dup, `{"option":"devolver","reason":"Lançamento duplicado"}`); rec.Code != http.StatusOK {
		t.Fatalf("cancel done = %d: %s", rec.Code, rec.Body.String())
	}
	if got := ledgerTrades(t, op)[lotID].Qty; got != 2 {
		t.Fatalf("panel lot = %d, want 2", got)
	}
	if got := ligaTasksOf(t, s, dup); len(got) != 2 || got[0] != "remove/1/done" || got[1] != "restore/1/pending" {
		t.Fatalf("liga tasks of dup = %v", got)
	}
}
