package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"opdeals/internal/adtestq"
)

func (s *Server) adTestRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/adtests", s.handleAdTestCreate)
	mux.HandleFunc("GET /api/adtests", s.handleAdTestList)
	mux.HandleFunc("POST /api/adtests/{id}/started", s.handleAdTestStarted)
	mux.HandleFunc("POST /api/adtests/{id}/meta", s.handleAdTestMeta)
	mux.HandleFunc("POST /api/adtests/{id}/finished", s.handleAdTestFinished)
	mux.HandleFunc("POST /api/adtests/{id}/failed", s.handleAdTestFailed)
	mux.HandleFunc("POST /api/adtests/{id}/creatives", s.handleAdTestAddCreative)
	mux.HandleFunc("POST /api/adtests/{id}/pause", s.handleAdTestPause)
	mux.HandleFunc("POST /api/aprovar-anuncio/{id}", s.handleAdTestDecide)
}

func adTestError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, adtestq.ErrNotFound):
		http.Error(w, err.Error(), http.StatusNotFound)
	case errors.Is(err, adtestq.ErrBadToken):
		http.Error(w, err.Error(), http.StatusForbidden)
	case errors.Is(err, adtestq.ErrNotPending), errors.Is(err, adtestq.ErrWrongStatus), errors.Is(err, adtestq.ErrOverBudget),
		errors.Is(err, adtestq.ErrTooManyAds), errors.Is(err, adtestq.ErrLastAd), errors.Is(err, adtestq.ErrDuplicate),
		errors.Is(err, adtestq.ErrTooManyAdsConsolidated), errors.Is(err, adtestq.ErrDuplicateWeek):
		http.Error(w, err.Error(), http.StatusConflict)
	case errors.Is(err, adtestq.ErrInvalidInput):
		http.Error(w, err.Error(), http.StatusBadRequest)
	default:
		http.Error(w, err.Error(), http.StatusInternalServerError)
	}
}

func (s *Server) handleAdTestCreate(w http.ResponseWriter, r *http.Request) {
	var in adtestq.Test
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	t, err := s.AdTests.Add(in)
	if err != nil {
		adTestError(w, err)
		return
	}
	writeJSON(w, t)
}

func (s *Server) handleAdTestList(w http.ResponseWriter, r *http.Request) {
	all, err := s.AdTests.List(r.URL.Query().Get("status"))
	if err != nil {
		adTestError(w, err)
		return
	}
	available, err := s.AdTests.Available()
	if err != nil {
		adTestError(w, err)
		return
	}
	messages, err := s.AdTests.AvailableFor("mensagens")
	if err != nil {
		adTestError(w, err)
		return
	}
	out := map[string]any{
		"items": all, "availableCents": available, "weeklyCapCents": adtestq.WeeklyCapCents,
		"availableMessagesCents": messages, "messagesWeeklyCapCents": adtestq.MessagesWeeklyCapCents,
		"messagesMonthlyCapCents": adtestq.MessagesMonthlyCapCents,
	}
	// ?week=AAAA-MM-DD: a sobra de vendas nessa semana (verba da consolidada da
	// semana que vem).
	if week := r.URL.Query().Get("week"); week != "" {
		if !adtestq.ValidWeek(week) {
			http.Error(w, "week precisa ser uma segunda-feira AAAA-MM-DD", http.StatusBadRequest)
			return
		}
		left, err := s.AdTests.AvailableInWeek(week)
		if err != nil {
			adTestError(w, err)
			return
		}
		out["week"], out["weekAvailableCents"] = week, left
	}
	writeJSON(w, out)
}

func (s *Server) handleAdTestStarted(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Meta    adtestq.Meta       `json:"meta"`
		EndsAt  time.Time          `json:"endsAt"`
		Carried []adtestq.Creative `json:"carried"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	t, err := s.AdTests.StartedCarrying(r.PathValue("id"), in.Meta, in.EndsAt, in.Carried)
	if err != nil {
		adTestError(w, err)
		return
	}
	writeJSON(w, t)
}

func (s *Server) handleAdTestMeta(w http.ResponseWriter, r *http.Request) {
	var in adtestq.Meta
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	t, err := s.AdTests.SetMeta(r.PathValue("id"), in)
	if err != nil {
		adTestError(w, err)
		return
	}
	writeJSON(w, t)
}

func (s *Server) handleAdTestFinished(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Summary    string `json:"summary"`
		SpentCents *int64 `json:"spentCents"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || strings.TrimSpace(in.Summary) == "" {
		http.Error(w, "informe o resumo do teste", http.StatusBadRequest)
		return
	}
	t, err := s.AdTests.FinishedSpent(r.PathValue("id"), strings.TrimSpace(in.Summary), in.SpentCents)
	if err != nil {
		adTestError(w, err)
		return
	}
	writeJSON(w, t)
}

func (s *Server) handleAdTestFailed(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Error string        `json:"error"`
		Meta  *adtestq.Meta `json:"meta"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || strings.TrimSpace(in.Error) == "" {
		http.Error(w, "informe o motivo da falha", http.StatusBadRequest)
		return
	}
	t, err := s.AdTests.Failed(r.PathValue("id"), strings.TrimSpace(in.Error), in.Meta)
	if err != nil {
		adTestError(w, err)
		return
	}
	writeJSON(w, t)
}

// handleAdTestAddCreative põe um criativo revisado num teste que já está no ar.
func (s *Server) handleAdTestAddCreative(w http.ResponseWriter, r *http.Request) {
	var in adtestq.Creative
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	t, err := s.AdTests.AddCreative(r.PathValue("id"), in)
	if err != nil {
		adTestError(w, err)
		return
	}
	writeJSON(w, t)
}

// handleAdTestPause pede a pausa de um anúncio de um teste no ar.
func (s *Server) handleAdTestPause(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Creative *int   `json:"creative"`
		Reason   string `json:"reason"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.Creative == nil || strings.TrimSpace(in.Reason) == "" {
		http.Error(w, "informe o criativo e o motivo da pausa", http.StatusBadRequest)
		return
	}
	t, err := s.AdTests.AskPause(r.PathValue("id"), *in.Creative, in.Reason)
	if err != nil {
		adTestError(w, err)
		return
	}
	writeJSON(w, t)
}

func (s *Server) handleAdTestDecide(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	var approve bool
	switch q.Get("acao") {
	case "aprovar":
		approve = true
	case "rejeitar":
	default:
		http.Error(w, "acao precisa ser aprovar ou rejeitar", http.StatusBadRequest)
		return
	}
	t, err := s.AdTests.Decide(r.PathValue("id"), q.Get("t"), approve)
	if err != nil {
		adTestError(w, err)
		return
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	if t.Status == adtestq.StatusApproved {
		_, _ = w.Write([]byte("Aprovado: o teste sobe no Meta na próxima rodada, com a verba aprovada.\n"))
		return
	}
	_, _ = w.Write([]byte("Rejeitado: o teste não vai ao ar e a verba volta para a semana.\n"))
}
