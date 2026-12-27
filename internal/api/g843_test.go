package api

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/syncqueue"
	"opdeals/internal/trades"
)

// G843: a saída (ou a devolução) da Liga que não entra na fila vira nota no pedido,
// além do log. A nota leva só item, quantidade e id do estoque. Pedidos inventados.

// brokenQueue é uma fila que não lê nem grava: o caminho passa por um arquivo comum.
func brokenQueue(t *testing.T) *syncqueue.Store {
	t.Helper()
	file := filepath.Join(t.TempDir(), "arquivo")
	if err := os.WriteFile(file, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	return syncqueue.NewStore(filepath.Join(file, "syncqueue.json"))
}

func ligaTeach(t *testing.T, f *checkoutFixture) {
	t.Helper()
	if _, err := f.store.SetLigaState(map[string]trades.LigaState{
		f.older.ID: {Listed: true, Qty: 1},
		f.newer.ID: {Listed: true, Qty: 2},
	}); err != nil {
		t.Fatal(err)
	}
}

func ligaNotes(notes string) []string {
	var out []string
	for _, n := range strings.Split(notes, "; ") {
		if strings.HasPrefix(n, ligaNote) {
			out = append(out, n)
		}
	}
	return out
}

// noCustomer confere que as notas da Liga não têm nada do cliente nem o texto do erro.
func noCustomer(t *testing.T, o orders.Order) {
	t.Helper()
	digits := func(s string) string {
		return strings.Map(func(r rune) rune {
			if r >= '0' && r <= '9' {
				return r
			}
			return -1
		}, s)
	}
	for _, n := range ligaNotes(o.Notes) {
		for _, v := range []string{o.Buyer.Name, o.Buyer.Email, digits(o.Buyer.CPF), digits(o.Buyer.Phone), o.Address.Street, digits(o.Address.CEP), "not a directory", "syncqueue.json"} {
			if v != "" && strings.Contains(n, v) {
				t.Fatalf("nota da Liga com dado do cliente ou do erro (%q): %q", v, n)
			}
		}
	}
}

func TestG843LigaExitFailureNotesOrder(t *testing.T) {
	f := checkoutServer(t)
	ligaTeach(t, f)
	f.s.SyncQueue = brokenQueue(t)
	var o orders.Order
	log := logOf(t, func() { o = f.paidOrder(t, 14) })
	if strings.Count(log, "[SYNC] falha ao enfileirar Teach x1") != 2 {
		t.Fatalf("log = %q", log)
	}
	notes := ligaNotes(o.Notes)
	if len(notes) != 2 {
		t.Fatalf("notas = %q", o.Notes)
	}
	for i, id := range o.Lines[0].TradeIDs {
		if want := ligaNote + "saída de Teach x1 (" + id + "), tirar à mão na Liga"; notes[i] != want {
			t.Fatalf("nota %d = %q, quer %q", i, notes[i], want)
		}
	}
	noCustomer(t, o)
}

func TestG843LigaQueueWorkingAddsNoNote(t *testing.T) {
	f := checkoutServer(t)
	ligaTeach(t, f)
	f.s.SyncQueue = syncqueue.NewStore(filepath.Join(t.TempDir(), "syncqueue.json"))
	if o := f.paidOrder(t, 14); len(ligaNotes(o.Notes)) != 0 {
		t.Fatalf("notas = %q", o.Notes)
	}
}

func TestG843LigaReturnFailureNotesOrder(t *testing.T) {
	t.Run("pendência não cancela", func(t *testing.T) {
		f := checkoutServer(t)
		ligaTeach(t, f)
		f.s.SyncQueue = syncqueue.NewStore(filepath.Join(t.TempDir(), "syncqueue.json"))
		o := f.paidOrder(t, 14)
		f.s.SyncQueue = brokenQueue(t)
		if rec := f.do(t, http.MethodPatch, "/api/orders/"+o.ID, map[string]string{"status": "refunded"}, adminHeaders); rec.Code != http.StatusOK {
			t.Fatalf("estorno: %d %s", rec.Code, rec.Body)
		}
		got := f.order(t, o.ID)
		notes := ligaNotes(got.Notes)
		if len(notes) != 2 || !strings.HasPrefix(notes[0], ligaNote+"pendência de Teach (") || !strings.HasSuffix(notes[0], ") não cancelada, conferir a fila") {
			t.Fatalf("notas = %q", got.Notes)
		}
		noCustomer(t, got)
	})
	t.Run("devolução não entra", func(t *testing.T) {
		f := checkoutServer(t)
		ligaTeach(t, f)
		dir := filepath.Join(t.TempDir(), "fila")
		f.s.SyncQueue = syncqueue.NewStore(filepath.Join(dir, "syncqueue.json"))
		o := f.paidOrder(t, 14)
		pending, _ := f.s.SyncQueue.List(syncqueue.StatusPending)
		for _, task := range pending {
			if _, err := f.s.SyncQueue.SetStatus(task.ID, syncqueue.StatusDone, ""); err != nil {
				t.Fatal(err)
			}
		}
		readOnly(t, dir)
		if rec := f.do(t, http.MethodPatch, "/api/orders/"+o.ID, map[string]string{"status": "refunded"}, adminHeaders); rec.Code != http.StatusOK {
			t.Fatalf("estorno: %d %s", rec.Code, rec.Body)
		}
		got := f.order(t, o.ID)
		notes := ligaNotes(got.Notes)
		if len(notes) != 2 || !strings.HasPrefix(notes[0], ligaNote+"devolução de Teach x1 (") || !strings.HasSuffix(notes[0], "), repor à mão na Liga") {
			t.Fatalf("notas = %q", got.Notes)
		}
		noCustomer(t, got)
	})
}

// A baixa que falha no meio volta as notas do pedido. A saída que já gravou não sai de
// novo na próxima tentativa, então a nota dela fica, uma vez só.
func TestG843LigaNoteSurvivesStockRetry(t *testing.T) {
	f := checkoutServer(t)
	ligaTeach(t, f)
	f.s.SyncQueue = brokenQueue(t)
	id, dir, _, _ := twoGameOrder(t, f)
	f.gw.payments[777] = mercadopago.Payment{ID: 777, Status: "approved", ExternalReference: id, AmountBRL: 260, Method: "pix"}
	readOnly(t, dir)
	for i := range 2 {
		if rec := f.webhook(t, "777", testWebhookSecret); rec.Code != http.StatusInternalServerError {
			t.Fatalf("aviso %d: %d %s", i, rec.Code, rec.Body)
		}
	}
	waiting := f.order(t, id)
	teach := func(o orders.Order) int {
		n := 0
		for _, note := range ligaNotes(o.Notes) {
			if strings.HasPrefix(note, ligaNote+"saída de Teach x1 (") {
				n++
			}
		}
		return n
	}
	if waiting.StockPending == nil || teach(waiting) != 1 {
		t.Fatalf("marca %+v, notas %q", waiting.StockPending, waiting.Notes)
	}
	if err := os.Chmod(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if rec := f.webhook(t, "777", testWebhookSecret); rec.Code != http.StatusOK {
		t.Fatalf("aviso depois do conserto: %d %s", rec.Code, rec.Body)
	}
	paid := f.order(t, id)
	if paid.Status != orders.StatusPaid || teach(paid) != 1 {
		t.Fatalf("pedido = %s, notas %q", paid.Status, paid.Notes)
	}
	noCustomer(t, paid)
}

func TestG843KeepLigaNotes(t *testing.T) {
	liga := ligaNote + "saída de Teach x1 (t1), tirar à mão na Liga"
	cases := []struct{ before, after, want string }{
		{"", "", ""},
		{"a", "a; sem estoque livre", "a"},
		{"a", "a; " + liga + "; sem estoque livre", "a; " + liga},
		{"a; " + liga, "a; " + liga + "; b", "a; " + liga},
		{"", liga, liga},
	}
	for _, c := range cases {
		if got := keepLigaNotes(c.before, c.after); got != c.want {
			t.Fatalf("keepLigaNotes(%q, %q) = %q, quer %q", c.before, c.after, got, c.want)
		}
	}
}
