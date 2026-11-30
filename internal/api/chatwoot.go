package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"strconv"
	"time"

	"opdeals/internal/chatwoot"
	"opdeals/internal/conversations"
	"opdeals/internal/whatsapp"
)

// Recebimento dos avisos do Chatwoot (pedido do Jairo de 30/11/2026). Desligado: sem
// CHATWOOT_WEBHOOK_SECRET a rota responde 404. Não responde ninguém e não muda quem
// atende o WhatsApp, que segue no WhatsApp Web.
func (s *Server) chatwootRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/whatsapp/chatwoot", s.handleChatwootWebhook)
	mux.HandleFunc("GET /api/postsale/agent/chatwoot", s.agentPeek(s.handleChatwootWaiting))
	mux.HandleFunc("GET /api/postsale/agent/chatwoot/conversas", s.agentPeek(s.handleChatwootList))
	mux.HandleFunc("GET /api/postsale/agent/chatwoot/conversas/{id}", s.agentPeek(s.handleChatwootRead))
	mux.HandleFunc("POST /api/postsale/agent/chatwoot/conversas/{id}/nota", s.agentPeek(s.handleChatwootNote))
	mux.HandleFunc("POST /api/postsale/agent/chatwoot/conversas/{id}/resposta", s.agentPeek(s.handleChatwootReply))
	mux.HandleFunc("POST /api/postsale/agent/chatwoot/conversas/{id}/humano", s.agentPeek(s.handleChatwootHuman))
	mux.HandleFunc("POST /api/postsale/agent/chatwoot/canal", s.agentPeek(s.handleChatwootChannel))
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
func (s *Server) handleChatwootWaiting(w http.ResponseWriter, r *http.Request) {
	out := chatwootWaiting{On: os.Getenv(chatwoot.EnvSecret) != "" && s.Chatwoot != nil, Channel: chatwoot.ChannelFrom(os.Getenv)}
	if out.On {
		s.dropOthers(r.Context())
		out.Count, out.OldestAt = s.Chatwoot.Waiting(s.psNow())
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, out)
}

// dropOthers tira da espera as conversas que este canal não atende, para o gatilho não
// acordar o Atendente por cliente do WhatsApp Web. Só olha algumas por vez.
func (s *Server) dropOthers(ctx context.Context) {
	client, now := s.chatwootClient(), s.psNow()
	for i, id := range s.Chatwoot.Settled(now) {
		if i == 10 {
			return
		}
		conv, err := client.Conversation(ctx, id)
		if errors.Is(err, chatwoot.ErrNotFound) || (err == nil && conv.Status != "pending") {
			s.Chatwoot.Done(id, now)
		}
	}
}

// Leitura e nota: só telefones de teste, só com as variáveis do Chatwoot no lugar. O
// Atendente nunca vê o token.
const chatwootReadBack = 7 * 24 * time.Hour

func (s *Server) chatwootClient() *chatwoot.Client {
	return chatwoot.NewClient(s.chatwootBase, chatwoot.ConfigFrom(os.Getenv))
}

func chatwootFail(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, chatwoot.ErrOff), errors.Is(err, chatwoot.ErrNotFound):
		agentError(w, http.StatusNotFound, err.Error())
	default:
		agentError(w, http.StatusBadGateway, err.Error())
	}
}

func chatwootID(r *http.Request) int64 {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		return 0
	}
	return id
}

type chatwootConversation struct {
	ID     int64     `json:"id"`
	Status string    `json:"situacao"`
	Open   bool      `json:"janela_24h"`
	Last   time.Time `json:"ultima_atividade,omitzero"`
	Name   string    `json:"nome,omitempty"`
	Phone  string    `json:"telefone"`
}

func conversationOut(c chatwoot.Conversation) chatwootConversation {
	out := chatwootConversation{ID: c.ID, Status: c.Status, Open: c.CanReply != nil && *c.CanReply, Name: c.Meta.Sender.Name, Phone: c.Phone()}
	if c.LastActivity > 0 {
		out.Last = time.Unix(int64(c.LastActivity), 0)
	}
	return out
}

type chatwootList struct {
	On            bool                   `json:"ligado"`
	Conversations []chatwootConversation `json:"conversas"`
}

func (s *Server) handleChatwootList(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	status := r.URL.Query().Get("situacao")
	if status == "" {
		status = "pending"
	}
	if status != "pending" && status != "open" {
		agentError(w, http.StatusBadRequest, "situação inválida: use pending ou open")
		return
	}
	out := chatwootList{Conversations: []chatwootConversation{}}
	list, err := s.chatwootClient().Conversations(r.Context(), status)
	if errors.Is(err, chatwoot.ErrOff) {
		writeJSON(w, out)
		return
	}
	if err != nil {
		chatwootFail(w, err)
		return
	}
	out.On = true
	for _, c := range list {
		out.Conversations = append(out.Conversations, conversationOut(c))
	}
	writeJSON(w, out)
}

type chatwootMessage struct {
	ID   int64     `json:"id"`
	From string    `json:"de"`
	Text string    `json:"texto"`
	At   time.Time `json:"em"`
	File bool      `json:"tem_arquivo,omitempty"`
}

type chatwootRead struct {
	Conversation chatwootConversation `json:"conversa"`
	Messages     []chatwootMessage    `json:"mensagens"`
}

// messageFrom não chuta: o que não é com certeza do cliente, nota ou aviso é da loja.
func messageFrom(m chatwoot.Message) string {
	switch {
	case m.FromCustomer():
		return "cliente"
	case m.Private:
		return "nota interna"
	case m.Type != nil && *m.Type == chatwoot.TypeActivity:
		return "aviso do sistema"
	}
	return "loja"
}

func (s *Server) handleChatwootRead(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	id, now := chatwootID(r), s.psNow()
	client := s.chatwootClient()
	conv, err := client.Conversation(r.Context(), id)
	if err != nil {
		chatwootFail(w, err)
		return
	}
	msgs, err := client.Messages(r.Context(), id, now.Add(-chatwootReadBack))
	if err != nil {
		chatwootFail(w, err)
		return
	}
	out := chatwootRead{Conversation: conversationOut(conv), Messages: []chatwootMessage{}}
	for _, m := range msgs {
		if !m.At().Before(now.Add(-chatwootReadBack)) {
			out.Messages = append(out.Messages, chatwootMessage{ID: m.ID, From: messageFrom(m), Text: m.Content, At: m.At(), File: m.HasFile()})
		}
	}
	if s.Chatwoot != nil {
		s.Chatwoot.Done(id, now)
	}
	writeJSON(w, out)
}

func (s *Server) handleChatwootNote(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Text string `json:"texto"`
	}
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		agentError(w, http.StatusBadRequest, "corpo inválido")
		return
	}
	if err := s.chatwootClient().Note(r.Context(), chatwootID(r), in.Text); err != nil {
		chatwootFail(w, err)
		return
	}
	writeJSON(w, map[string]bool{"ok": true})
}

func (s *Server) handleChatwootReply(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Text     string `json:"texto"`
		LastSeen int64  `json:"ultima_mensagem"`
	}
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		agentError(w, http.StatusBadRequest, "corpo inválido")
		return
	}
	if s.ChatwootSent == nil {
		chatwootFail(w, chatwoot.ErrOff)
		return
	}
	s.chatwootSetup.Do(func() {
		s.chatwootSender.Ledger, s.chatwootSender.Busy = s.ChatwootSent, s.postSaleHas
	})
	out, err := s.chatwootSender.Send(r.Context(), s.chatwootClient(), chatwoot.ChannelFrom(os.Getenv), os.Getenv(chatwoot.EnvMode),
		chatwoot.SendInput{Conversation: chatwootID(r), LastSeen: in.LastSeen, Text: in.Text}, s.psNow())
	if err != nil {
		chatwootFail(w, err)
		return
	}
	writeJSON(w, out)
}

// postSaleHas diz se o pós-venda, que segue no WhatsApp Web, está com este telefone:
// mensagem na fila, esperando resposta ou com uma pessoa, na janela dele.
func (s *Server) postSaleHas(key string, now time.Time) (bool, error) {
	if s.PostSale.Conversations == nil {
		return false, errors.New("pós-venda desligado")
	}
	all, err := s.PostSale.Conversations.List()
	if err != nil {
		return false, err
	}
	for _, c := range all {
		switch c.State {
		case conversations.StateQueued, conversations.StateWait, conversations.StateActive, conversations.StateHuman:
			if whatsapp.PhoneKey(c.Phone) == key && (c.WindowEndsAt.IsZero() || now.Before(c.WindowEndsAt)) {
				return true, nil
			}
		}
	}
	return false, nil
}

func (s *Server) handleChatwootHuman(w http.ResponseWriter, r *http.Request) {
	if err := s.chatwootClient().Human(r.Context(), chatwootID(r)); err != nil {
		chatwootFail(w, err)
		return
	}
	writeJSON(w, map[string]bool{"ok": true})
}

// handleChatwootChannel diz ao WhatsApp Web se ele pode responder este telefone. O
// telefone vem no corpo, para não aparecer em log de endereço.
func (s *Server) handleChatwootChannel(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Phone string `json:"telefone"`
	}
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		agentError(w, http.StatusBadRequest, "corpo inválido")
		return
	}
	channel := chatwoot.ChannelFrom(os.Getenv).For(whatsapp.PhoneKey(in.Phone), chatwoot.ConfigFrom(os.Getenv))
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, map[string]chatwoot.Channel{"canal": channel})
}
