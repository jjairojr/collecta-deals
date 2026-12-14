package api

import (
	"errors"
	"net/http"

	"opdeals/internal/purchases"
	"opdeals/internal/trades"
)

// Rotas estreitas de "Entregue" (lote 178, G579). As duas só marcam: não
// leem corpo, nunca desmarcam e não mudam nada além da marca e da data de
// entrega. Repetir não muda a data. Desmarcar segue pelo PUT da edição.

var errZeroQty = errors.New("lote com quantidade zero: não muda")

// handlePurchaseDelivered marca todos os lotes de uma compra, em todos os
// jogos e nos acessórios. Booster de caixa aberta guarda a compra da caixa,
// então entra junto. Cada livro grava de uma vez; se um falhar no meio, os
// anteriores já ficaram marcados, e repetir é seguro.
func (s *Server) handlePurchaseDelivered(w http.ResponseWriter, r *http.Request) {
	if s.purchases == nil {
		http.Error(w, "purchases store unavailable", http.StatusServiceUnavailable)
		return
	}
	id := r.PathValue("id")
	if _, err := s.purchaseByID(id); errors.Is(err, purchases.ErrNotFound) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	} else if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	var marked, already, skipped int
	for _, st := range s.allLedgers() {
		res, err := st.MarkDelivered(func(t trades.Trade) bool { return t.PurchaseID == id })
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		marked += res.Marked
		already += len(res.Lots) - res.Marked
		skipped += res.Skipped
	}
	writeJSON(w, map[string]int{"marked": marked, "already": already, "skipped": skipped})
}

// handleTradeDelivered marca um lote só, achado no livro do jogo de ?game= ou
// nos acessórios. Responde o lote como ficou.
func (s *Server) handleTradeDelivered(w http.ResponseWriter, r *http.Request) {
	gs := s.stackFor(r.URL.Query())
	id := r.PathValue("id")
	updated, err := onLedger(s.ledgersFor(gs), func(st *trades.Store) (trades.Trade, error) {
		res, err := st.MarkDelivered(func(t trades.Trade) bool { return t.ID == id })
		switch {
		case err != nil:
			return trades.Trade{}, err
		case res.Skipped > 0:
			return trades.Trade{}, errZeroQty
		case len(res.Lots) == 0:
			return trades.Trade{}, trades.ErrNotFound
		}
		return res.Lots[0], nil
	})
	switch {
	case errors.Is(err, trades.ErrNotFound):
		http.Error(w, "not found", http.StatusNotFound)
	case errors.Is(err, errZeroQty):
		http.Error(w, err.Error(), http.StatusConflict)
	case err != nil:
		http.Error(w, err.Error(), http.StatusInternalServerError)
	default:
		writeJSON(w, updated)
	}
}
