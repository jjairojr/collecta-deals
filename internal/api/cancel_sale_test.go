package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sort"
	"sync"
	"testing"

	"opdeals/internal/syncqueue"
	"opdeals/internal/trades"
)

func cancelSale(t *testing.T, s *Server, id, body string) *httptest.ResponseRecorder {
	t.Helper()
	return queueCall(t, http.MethodPost, "/api/trades/"+id+"/cancel?game=onepiece", id, body, s.handleTradesCancel)
}

// ligaRemovalDone marca como feitas as remoções da Liga, como o robô faz depois da
// venda: assim a volta ao estoque precisa de uma tarefa nova de devolução.
func ligaRemovalDone(t *testing.T, s *Server) {
	t.Helper()
	for _, task := range pendingTasks(t, s) {
		if _, err := s.SyncQueue.SetStatus(task.ID, syncqueue.StatusDone, ""); err != nil {
			t.Fatal(err)
		}
	}
}

// queueShape é a fila inteira sem ids e datas, para comparar o cancelar com o desfazer.
func queueShape(t *testing.T, s *Server) []string {
	t.Helper()
	all, err := s.SyncQueue.List("")
	if err != nil {
		t.Fatal(err)
	}
	out := make([]string, 0, len(all))
	for _, task := range all {
		out = append(out, fmt.Sprintf("%s/%s/%d/%s", task.Target, task.Action, task.Qty, task.Status))
	}
	sort.Strings(out)
	return out
}

func cancelBody(t *testing.T, rec *httptest.ResponseRecorder) cancelSaleResponse {
	t.Helper()
	var out cancelSaleResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("body %q: %v", rec.Body.String(), err)
	}
	return out
}

// Devolver faz o mesmo que o desfazer no estoque e na fila da Liga, e a venda fica registrada.
func TestCancelRestockMatchesUnsellAndLigaQueue(t *testing.T) {
	ref, refOp := queueServer(t)
	a := createTrade(t, ref, "onepiece", ligaItem)
	sellTrade(t, ref, a.ID, `{"qty":2,"sellPrice":300,"buyer":"Fulano","channel":"balcao"}`)
	ligaRemovalDone(t, ref)
	if rec := unsellTrade(t, ref, soldIDOther(t, refOp, a.ID)); rec.Code != http.StatusOK {
		t.Fatalf("unsell = %d", rec.Code)
	}

	s, op := queueServer(t)
	b := createTrade(t, s, "onepiece", ligaItem)
	sellTrade(t, s, b.ID, `{"qty":2,"sellPrice":300,"buyer":"Fulano","channel":"balcao"}`)
	ligaRemovalDone(t, s)
	sold := soldIDOther(t, op, b.ID)
	rec := cancelSale(t, s, sold, `{"option":"devolver","reason":"cliente desistiu","by":"Ana"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("cancel = %d: %s", rec.Code, rec.Body.String())
	}
	out := cancelBody(t, rec)
	if out.Already || out.Restored == nil || out.Restored.ID != b.ID || out.Restored.Qty != 3 {
		t.Fatalf("cancel body = %+v", out)
	}
	got := ledgerTrades(t, op)
	if len(got) != 1 || got[b.ID].Qty != 3 || got[b.ID].Status != "holding" {
		t.Fatalf("ledger = %+v", got)
	}
	want, have := queueShape(t, ref), queueShape(t, s)
	if fmt.Sprint(want) != fmt.Sprint(have) {
		t.Fatalf("liga queue: cancel %v, unsell %v", have, want)
	}
	if p := pendingTasks(t, s); len(p) != 1 || p[0].Action != syncqueue.ActionRestore || p[0].Qty != 2 {
		t.Fatalf("pending = %+v, want one restore x2", p)
	}
	recs, err := op.Cancellations()
	if err != nil || len(recs) != 1 || recs[0].Reason != "cliente desistiu" || recs[0].By != "Ana" || recs[0].Sale.SellPrice != 300 {
		t.Fatalf("records = %+v, %v", recs, err)
	}
}

// A venda cancelada sai das vendas e do lucro do painel.
func TestCancelledSaleLeavesSalesAndProfit(t *testing.T) {
	s, op := queueServer(t)
	item := createTrade(t, s, "onepiece", `{"number":"OP16-080","name":"Teach","set":"OP16","qty":2,"buyBRL":100,"status":"holding"}`)
	sellTrade(t, s, item.ID, `{"qty":1,"sellPrice":300,"buyer":"Fulano","channel":"balcao"}`)
	sold := soldIDOther(t, op, item.ID)
	if rec := cancelSale(t, s, sold, `{"option":"duplicada","reason":"lançamento duplicado"}`); rec.Code != http.StatusOK {
		t.Fatalf("cancel = %d: %s", rec.Code, rec.Body.String())
	}
	all, err := op.List()
	if err != nil {
		t.Fatal(err)
	}
	p := trades.BuildPortfolio(all, 0, 1, nil)
	if p.Summary.Sold != 0 || p.Summary.ProceedsBRL != 0 || p.Summary.RealizedBRL != 0 {
		t.Fatalf("summary still counts the sale: %+v", p.Summary)
	}
	// Duplicada não devolve: o lote segue com 1 e a fila da Liga não ganha nada.
	if got := ledgerTrades(t, op); len(got) != 1 || got[item.ID].Qty != 1 {
		t.Fatalf("ledger = %+v", got)
	}
	if tasks := pendingTasks(t, s); len(tasks) != 0 {
		t.Fatalf("duplicate queued %+v", tasks)
	}
}

func TestCancelTwiceAndParallelTouchesStockOnce(t *testing.T) {
	s, op := queueServer(t)
	item := createTrade(t, s, "onepiece", ligaItem)
	sellTrade(t, s, item.ID, `{"qty":1,"sellPrice":150,"channel":"balcao"}`)
	ligaRemovalDone(t, s)
	sold := soldIDOther(t, op, item.ID)
	var wg sync.WaitGroup
	codes := make(chan int, 8)
	fresh := make(chan bool, 8)
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			rec := cancelSale(t, s, sold, `{"option":"devolver","reason":"clique duplo"}`)
			codes <- rec.Code
			if rec.Code == http.StatusOK {
				fresh <- !cancelBody(t, rec).Already
			}
		}()
	}
	wg.Wait()
	close(codes)
	close(fresh)
	for c := range codes {
		if c != http.StatusOK {
			t.Fatalf("parallel cancel = %d", c)
		}
	}
	n := 0
	for f := range fresh {
		if f {
			n++
		}
	}
	if n != 1 {
		t.Fatalf("fresh cancels = %d, want 1", n)
	}
	if rec := cancelSale(t, s, sold, `{"option":"duplicada","reason":"de novo"}`); rec.Code != http.StatusOK || !cancelBody(t, rec).Already {
		t.Fatalf("again = %d: %s", rec.Code, rec.Body.String())
	}
	if got := ledgerTrades(t, op); len(got) != 1 || got[item.ID].Qty != 3 {
		t.Fatalf("ledger = %+v", got)
	}
	if p := pendingTasks(t, s); len(p) != 1 || p[0].Action != syncqueue.ActionRestore {
		t.Fatalf("pending = %+v, want one restore", p)
	}
}

func TestCancelSiteSaleRefused(t *testing.T) {
	s, op := queueServer(t)
	item := createTrade(t, s, "onepiece", `{"number":"OP16-080","name":"Teach","set":"OP16","qty":2,"buyBRL":100,"status":"holding"}`)
	sellTrade(t, s, item.ID, `{"sellPrice":300,"buyer":"Maria — Site #7","channel":"site"}`)
	before := ledgerTrades(t, op)
	// G1333 C6 (mutante G6): o texto vem escrito aqui, igual ao do painel (web/src/cancelSale.ts).
	const want = "Venda do site: o cancelamento e o estorno são feitos no pedido, em Pedidos."
	for _, option := range []string{"devolver", "duplicada"} {
		rec := cancelSale(t, s, item.ID, `{"option":"`+option+`","reason":"x"}`)
		var body map[string]any
		if rec.Code != http.StatusConflict || json.Unmarshal(rec.Body.Bytes(), &body) != nil || body["error"] != want {
			t.Fatalf("site %s = %d: %s", option, rec.Code, rec.Body.String())
		}
	}
	after := ledgerTrades(t, op)
	if len(after) != len(before) || after[item.ID].Status != "sold" || after[item.ID].SellPrice != 300 {
		t.Fatalf("site sale changed: %+v", after)
	}
	if recs, _ := op.Cancellations(); len(recs) != 0 {
		t.Fatalf("records = %+v", recs)
	}
}

func TestCancelBadInput(t *testing.T) {
	s, op := queueServer(t)
	item := createTrade(t, s, "onepiece", `{"number":"OP16-080","name":"Teach","set":"OP16","qty":1,"buyBRL":100,"status":"holding"}`)
	if rec := cancelSale(t, s, item.ID, `{"option":"devolver","reason":"x"}`); rec.Code != http.StatusConflict {
		t.Fatalf("holding = %d, want 409", rec.Code)
	}
	sellTrade(t, s, item.ID, `{"sellPrice":300,"channel":"balcao"}`)
	if rec := cancelSale(t, s, item.ID, `{"option":"sumir","reason":"x"}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("option = %d, want 400", rec.Code)
	}
	if rec := cancelSale(t, s, item.ID, `{"option":"devolver"}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("reason = %d, want 400", rec.Code)
	}
	if rec := cancelSale(t, s, "nope", `{"option":"devolver","reason":"x"}`); rec.Code != http.StatusNotFound {
		t.Fatalf("unknown = %d, want 404", rec.Code)
	}
	if got := ledgerTrades(t, op); got[item.ID].Status != "sold" {
		t.Fatalf("refused cancel changed the sale: %+v", got)
	}
}

// G1332 (decisão do CEO): devolver uma venda sem lastro dá 409 com o aviso e não
// mexe em nada; apagar o lançamento continua valendo.
func TestCancelRestockRefusesSemLastro(t *testing.T) {
	s, op := queueServer(t)
	sold := createTrade(t, s, "onepiece", `{"name":"Luffy","number":"OP01-001","qty":1,"status":"sold","sellPrice":50,"sellDate":"2026-12-26","buyer":"Fulano","channel":"balcao"}`)
	if !sold.SemLastro {
		t.Fatal("setup: sale must be semLastro")
	}
	before := ledgerTrades(t, op)
	rec := cancelSale(t, s, sold.ID, `{"option":"devolver","reason":"cliente desistiu"}`)
	if rec.Code != http.StatusConflict {
		t.Fatalf("cancel = %d: %s", rec.Code, rec.Body.String())
	}
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil ||
		body["error"] != "Esta venda foi lançada sem lastro e não tirou unidade do estoque. Use Apagar lançamento." {
		t.Fatalf("body = %q", rec.Body.String())
	}
	if after := ledgerTrades(t, op); fmt.Sprint(after) != fmt.Sprint(before) {
		t.Fatalf("ledger changed: %+v -> %+v", before, after)
	}
	if recs, err := op.Cancellations(); err != nil || len(recs) != 0 {
		t.Fatalf("records = %+v, %v", recs, err)
	}
	if p := pendingTasks(t, s); len(p) != 0 {
		t.Fatalf("pending = %+v", p)
	}
	if rec := cancelSale(t, s, sold.ID, `{"option":"duplicada","reason":"lançamento duplicado"}`); rec.Code != http.StatusOK {
		t.Fatalf("duplicada = %d: %s", rec.Code, rec.Body.String())
	}
	if got := ledgerTrades(t, op); len(got) != 0 {
		t.Fatalf("ledger = %+v, want empty", got)
	}
}

// G1333 (mutante M5): numa venda sem lastro, pedido sem opção válida ou sem motivo
// é 400, como em qualquer venda. A trava do sem lastro (409) vem depois da conferência
// do pedido; nada muda no estoque nem nos registros.
func TestCancelSemLastroBadRequestIs400(t *testing.T) {
	s, op := queueServer(t)
	sold := createTrade(t, s, "onepiece", `{"name":"Luffy","number":"OP01-001","qty":1,"status":"sold","sellPrice":50,"sellDate":"2026-12-26","buyer":"Fulano","channel":"balcao"}`)
	if !sold.SemLastro {
		t.Fatal("setup: sale must be semLastro")
	}
	before := ledgerTrades(t, op)
	for name, body := range map[string]string{
		"devolver sem motivo":     `{"option":"devolver"}`,
		"devolver motivo espaços": `{"option":"devolver","reason":"   "}`,
		"opção desconhecida":      `{"option":"trocar","reason":"cliente desistiu"}`,
		"sem opção":               `{"reason":"cliente desistiu"}`,
	} {
		if rec := cancelSale(t, s, sold.ID, body); rec.Code != http.StatusBadRequest {
			t.Fatalf("%s = %d, want 400: %s", name, rec.Code, rec.Body.String())
		}
	}
	if after := ledgerTrades(t, op); fmt.Sprint(after) != fmt.Sprint(before) {
		t.Fatalf("ledger changed: %+v -> %+v", before, after)
	}
	if recs, err := op.Cancellations(); err != nil || len(recs) != 0 {
		t.Fatalf("records = %+v, %v", recs, err)
	}
}

// Venda do lote inteiro (qty 1) não divide o lote nem tem SplitFrom, mas tem lastro:
// devolver traz o lote de volta, como antes.
func TestCancelRestockWholeLotWithoutSplitFrom(t *testing.T) {
	s, op := queueServer(t)
	item := createTrade(t, s, "onepiece", `{"number":"OP16-080","name":"Teach","set":"OP16","qty":1,"buyBRL":100,"status":"holding"}`)
	sellTrade(t, s, item.ID, `{"qty":1,"sellPrice":300,"buyer":"Fulano","channel":"balcao"}`)
	if got := ledgerTrades(t, op)[item.ID]; got.Status != "sold" || got.SplitFrom != "" || got.SemLastro {
		t.Fatalf("setup: sale = %+v", got)
	}
	rec := cancelSale(t, s, item.ID, `{"option":"devolver","reason":"cliente desistiu"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("cancel = %d: %s", rec.Code, rec.Body.String())
	}
	got := ledgerTrades(t, op)
	if len(got) != 1 || got[item.ID].Status != "holding" || got[item.ID].Qty != 1 || got[item.ID].BuyBRL != 100 {
		t.Fatalf("ledger = %+v", got)
	}
}
