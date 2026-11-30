package api

import (
	"encoding/json"
	"errors"
	"net/http"

	"opdeals/internal/consent"
	"opdeals/internal/orders"
)

func (s *Server) consentRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/consents/summary", s.adminOnly(s.handleConsentSummary))
	mux.HandleFunc("POST /api/consents/leave", s.adminOnly(s.handleConsentLeave(consent.SourcePanel)))
	mux.HandleFunc("POST /api/postsale/agent/consents/leave", s.agentOnly(s.handleConsentLeave(consent.SourceChat)))
}

// recordOptIn guarda o aceite da caixa do checkout. Nunca atrapalha a compra: se não
// der para gravar, o log diz o pedido (sem telefone) e o pedido segue.
func (s *Server) recordOptIn(o orders.Order, version string) {
	if s.Consents == nil || !o.MarketingOptIn {
		return
	}
	if version == "" {
		version = consent.VersionBeforeTag
	}
	if err := s.Consents.Accept(o.Buyer.Phone, consent.SourceCheckout, version, o.Number, s.psNow()); err != nil {
		s.logCheckout("aceite de novidades do pedido #%d não foi gravado: %v", o.Number, err)
	}
}

type consentSummary struct {
	consent.Summary
	// Earlier são telefones que marcaram a caixa antes de existir este registro e não
	// fizeram escolha depois. Não entram em lista nenhuma.
	Earlier int `json:"anterioresForaDaLista"`
}

func (s *Server) handleConsentSummary(w http.ResponseWriter, r *http.Request) {
	out := consentSummary{}
	var err error
	if out.Summary, err = s.Consents.Summary(); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	known, err := s.Consents.Known()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	all, err := s.Checkout.Orders.List()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	for _, o := range all {
		if !o.MarketingOptIn {
			continue
		}
		if key, err := consent.Key(o.Buyer.Phone); err == nil && !known[key] {
			known[key] = true
			out.Earlier++
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, out)
}

func (s *Server) handleConsentLeave(source string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Phone string `json:"telefone"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&in); err != nil {
			writeError(w, http.StatusBadRequest, map[string]any{"error": "pedido inválido"})
			return
		}
		err := s.Consents.Leave(in.Phone, source, s.psNow())
		switch {
		case errors.Is(err, consent.ErrPhone):
			writeError(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
			return
		case err != nil:
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]bool{"ok": true})
	}
}
