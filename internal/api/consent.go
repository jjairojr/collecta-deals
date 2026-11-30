package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"opdeals/internal/consent"
	"opdeals/internal/orders"
)

func (s *Server) consentRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/consents/summary", s.adminOnly(s.handleConsentSummary))
	mux.HandleFunc("POST /api/consents/leave", s.adminOnly(s.handleConsentLeave(consent.SourcePanel)))
	mux.HandleFunc("POST /api/postsale/agent/consents/leave", s.agentOnly(s.handleConsentLeave(consent.SourceChat)))
}

// optInSlow é quando uma gravação de aceite que não terminou vira linha no log.
var optInSlow = 5 * time.Second

// marketingText é a versão do texto que o pedido guarda. Quem manda o aceite sem
// versão viu o texto antigo; versão que não existe fica vazia e o log avisa.
func marketingText(optIn bool, version string) string {
	if !optIn {
		return ""
	}
	if version == "" {
		return consent.VersionBeforeTag
	}
	if _, ok := consent.Texts[version]; !ok {
		return ""
	}
	return version
}

// recordOptInLater guarda o aceite da caixa do checkout sem segurar a resposta da
// compra: grava por fora, com a hora do pedido. Falha, demora ou panic vira linha no
// log com o número do pedido (sem telefone); o pedido guarda a escolha e o texto.
func (s *Server) recordOptInLater(o orders.Order) {
	if s.Consents == nil || !o.MarketingOptIn {
		return
	}
	store, at, logf := s.Consents, s.psNow(), s.logCheckout
	if s.logOptIn != nil {
		logf = s.logOptIn
	}
	slow := time.AfterFunc(optInSlow, func() {
		logf("aceite de novidades do pedido #%d ainda não foi gravado depois de %v", o.Number, optInSlow)
	})
	go func() {
		defer slow.Stop()
		// Um panic numa goroutine derruba o servidor inteiro.
		defer func() {
			if r := recover(); r != nil {
				logf("aceite de novidades do pedido #%d não foi gravado: panic", o.Number)
			}
		}()
		if err := store.Accept(o.Buyer.Phone, consent.SourceCheckout, o.MarketingText, o.Number, at); err != nil {
			logf("aceite de novidades do pedido #%d não foi gravado: %v", o.Number, err)
		}
	}()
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
