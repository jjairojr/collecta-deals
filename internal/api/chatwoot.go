package api

import (
	"errors"
	"io"
	"net/http"
	"os"
	"time"

	"opdeals/internal/chatwoot"
)

// Recebimento dos avisos do Chatwoot (pedido do Jairo de 30/11/2026). Desligado: sem
// CHATWOOT_WEBHOOK_SECRET a rota responde 404. Não responde ninguém e não muda quem
// atende o WhatsApp, que segue no WhatsApp Web.
func (s *Server) chatwootRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/whatsapp/chatwoot", s.handleChatwootWebhook)
	mux.HandleFunc("GET /api/postsale/agent/chatwoot", s.agentPeek(s.handleChatwootWaiting))
}

func (s *Server) handleChatwootWebhook(w http.ResponseWriter, r *http.Request) {
	secret := os.Getenv(chatwoot.EnvSecret)
	if secret == "" || s.Chatwoot == nil {
		http.NotFound(w, r)
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, chatwoot.MaxBody))
	if err != nil {
		http.Error(w, "corpo inválido", http.StatusBadRequest)
		return
	}
	now := s.psNow()
	if err := chatwoot.Verify(secret, r.Header.Get("X-Chatwoot-Signature"), r.Header.Get("X-Chatwoot-Timestamp"), body, now); err != nil {
		// Nada do corpo nem dos cabeçalhos no log: a rota é pública.
		status := http.StatusUnauthorized
		if errors.Is(err, chatwoot.ErrStale) {
			status = http.StatusRequestTimeout
		}
		http.Error(w, err.Error(), status)
		return
	}
	n, ok, err := chatwoot.Parse(body)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if ok {
		s.Chatwoot.Add(r.Header.Get("X-Chatwoot-Delivery"), n.Conversation, now)
	}
	w.WriteHeader(http.StatusOK)
}

type chatwootWaiting struct {
	On       bool             `json:"recebendo"`
	Channel  chatwoot.Channel `json:"canal"`
	Count    int              `json:"esperando"`
	OldestAt time.Time        `json:"desde,omitzero"`
}

// handleChatwootWaiting é o que o gatilho do Mac pergunta: só quantidade e hora.
func (s *Server) handleChatwootWaiting(w http.ResponseWriter, _ *http.Request) {
	out := chatwootWaiting{On: os.Getenv(chatwoot.EnvSecret) != "" && s.Chatwoot != nil, Channel: chatwoot.ChannelFrom(os.Getenv)}
	if out.On {
		out.Count, out.OldestAt = s.Chatwoot.Waiting(s.psNow())
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, out)
}
