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
	mux.HandleFunc("POST /api/consents/import", s.adminOnly(s.handleConsentImport))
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

// oldBoxUntil é quando o site trocou o texto da caixa (deploy do #51, 30/11/2026).
// Pedido de antes, sem versão guardada, só pode ter visto o texto antigo. Depois disso,
// sem versão, não dá para saber o que a pessoa leu: fica fora.
var oldBoxUntil = time.Date(2026, 11, 30, 13, 36, 0, 0, saoPaulo)

// oldOptIns são os pedidos com a caixa marcada, com o texto que a pessoa leu.
func oldOptIns(all []orders.Order) []consent.Old {
	var out []consent.Old
	for _, o := range all {
		if !o.MarketingOptIn {
			continue
		}
		version := o.MarketingText
		if version == "" && o.CreatedAt.Before(oldBoxUntil) {
			version = consent.VersionBeforeTag
		}
		out = append(out, consent.Old{Phone: o.Buyer.Phone, Version: version, Order: o.Number, At: o.CreatedAt})
	}
	return out
}

// handleConsentImport inclui quem marcou a caixa e não está no registro (decisão do
// Jairo de 30/11/2026). Sem {"aplicar": true} só conta. Responde e registra só números.
func (s *Server) handleConsentImport(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Apply bool `json:"aplicar"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, map[string]any{"error": "pedido inválido"})
		return
	}
	all, err := s.Checkout.Orders.List()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	res, err := s.Consents.Import(oldOptIns(all), in.Apply)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if in.Apply {
		s.logCheckout("aceites antigos: %d pessoas incluídas, %d ativos antes, %d depois", res.Added, res.Before, res.After)
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, res)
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
