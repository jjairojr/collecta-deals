package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"opdeals/internal/syncqueue"
	"opdeals/internal/trades"
)

// ligaNote abre a nota do pedido quando a fila da Liga não grava (G843). Só nome do
// item, quantidade e id do estoque: nada do cliente nem do erro.
const ligaNote = "Liga fora da fila: "

// queueStockExit põe a saída do item na fila da Liga. Se a fila não gravar, devolve a
// nota para o pedido (o painel ignora); o log segue igual.
func (s *Server) queueStockExit(game string, sold trades.Trade) string {
	if s.SyncQueue == nil || !sold.LigaListed {
		return ""
	}
	channel := trades.ChannelOf(sold)
	if channel == trades.ChannelLiga || channel == trades.ChannelMyP {
		return ""
	}
	reason := "venda " + channel
	if w := trades.WriteOffOf(sold); w != "" {
		reason = "baixa sem venda: " + w
	}
	qty := sold.Qty
	if qty <= 0 {
		qty = 1
	}
	_, err := s.SyncQueue.Add(syncqueue.Task{
		Game:      game,
		TradeID:   sold.ID,
		Name:      sold.Name,
		Number:    sold.Number,
		Variant:   sold.Variant,
		Condition: sold.Condition,
		Target:    syncqueue.TargetLiga,
		Action:    syncqueue.ActionRemove,
		Qty:       qty,
		Reason:    reason,
	})
	if err != nil {
		fmt.Printf("[SYNC] falha ao enfileirar %s x%d (%s): %v\n", sold.Name, qty, sold.ID, err)
		return fmt.Sprintf("%ssaída de %s x%d (%s), tirar à mão na Liga", ligaNote, sold.Name, qty, sold.ID)
	}
	return ""
}

// queueStockReturn é o contrário: desfaz a saída na fila da Liga ou põe a devolução.
// Mesma regra da nota do queueStockExit.
func (s *Server) queueStockReturn(game string, sale trades.Trade) string {
	if s.SyncQueue == nil || !sale.LigaListed || trades.ChannelOf(sale) == trades.ChannelLiga {
		return ""
	}
	cancelled, err := s.SyncQueue.CancelOpen(sale.ID, syncqueue.ActionRemove, "cancelada: venda desfeita")
	if err != nil {
		fmt.Printf("[SYNC] falha ao cancelar pendência de %s (%s): %v\n", sale.Name, sale.ID, err)
		return fmt.Sprintf("%spendência de %s (%s) não cancelada, conferir a fila", ligaNote, sale.Name, sale.ID)
	}
	if cancelled > 0 {
		return ""
	}
	qty := sale.Qty
	if qty <= 0 {
		qty = 1
	}
	_, err = s.SyncQueue.Add(syncqueue.Task{
		Game:      game,
		TradeID:   sale.ID,
		Name:      sale.Name,
		Number:    sale.Number,
		Variant:   sale.Variant,
		Condition: sale.Condition,
		Target:    syncqueue.TargetLiga,
		Action:    syncqueue.ActionRestore,
		Qty:       qty,
		Reason:    "venda desfeita",
	})
	if err != nil {
		fmt.Printf("[SYNC] falha ao enfileirar devolução %s x%d (%s): %v\n", sale.Name, qty, sale.ID, err)
		return fmt.Sprintf("%sdevolução de %s x%d (%s), repor à mão na Liga", ligaNote, sale.Name, qty, sale.ID)
	}
	return ""
}

// keepLigaNotes devolve as notas de antes com as da Liga que entraram depois. A baixa que
// falha no meio volta as notas do pedido, mas a saída que já gravou não sai de novo na
// próxima tentativa: a nota dela não pode sumir.
func keepLigaNotes(before, after string) string {
	for _, n := range strings.Split(after, "; ") {
		if strings.HasPrefix(n, ligaNote) && !strings.Contains(before, n) {
			before = appendNote(before, n)
		}
	}
	return before
}

func (s *Server) handleSyncQueueList(w http.ResponseWriter, r *http.Request) {
	if s.SyncQueue == nil {
		http.Error(w, "sync queue unavailable", http.StatusServiceUnavailable)
		return
	}
	all, err := s.SyncQueue.List(r.URL.Query().Get("status"))
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string][]syncqueue.Task{"tasks": all})
}

func (s *Server) setSyncStatus(w http.ResponseWriter, r *http.Request, status, errMsg string) {
	if s.SyncQueue == nil {
		http.Error(w, "sync queue unavailable", http.StatusServiceUnavailable)
		return
	}
	task, err := s.SyncQueue.SetStatus(r.PathValue("id"), status, errMsg)
	if errors.Is(err, syncqueue.ErrNotFound) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, task)
}

func (s *Server) handleSyncQueueDone(w http.ResponseWriter, r *http.Request) {
	s.setSyncStatus(w, r, syncqueue.StatusDone, "")
}

func (s *Server) handleSyncQueueRetry(w http.ResponseWriter, r *http.Request) {
	s.setSyncStatus(w, r, syncqueue.StatusPending, "")
}

func (s *Server) handleSyncQueueError(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Error string `json:"error"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	s.setSyncStatus(w, r, syncqueue.StatusError, in.Error)
}
