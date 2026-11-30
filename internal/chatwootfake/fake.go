// Package chatwootfake é um Chatwoot de mentira para os testes, com as rotas, os tokens
// e os limites de página da documentação lida em 30/11/2026. Não é o Chatwoot real.
package chatwootfake

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
)

const (
	Account   = 9
	Inbox     = 4
	ReadToken = "token-leitura"
	BotToken  = "token-robo"
)

type Write struct {
	Path string
	Body map[string]any
}

type Server struct {
	*httptest.Server
	mu       sync.Mutex
	convs    map[int64]map[string]any
	messages map[int64][]map[string]any
	writes   []Write
	nextID   int64
	// Status, se não for zero, é a resposta de tudo.
	Status int
	// OldestFirst devolve as mensagens mais velhas na página sem parâmetro.
	OldestFirst bool
	// StuckStatus aceita a troca de situação e não troca.
	StuckStatus bool
	// PublicNote devolve a nota como se fosse pública.
	PublicNote bool
	dropWrites bool
}

func New() *Server {
	s := &Server{convs: map[int64]map[string]any{}, messages: map[int64][]map[string]any{}, nextID: 1000}
	s.Server = httptest.NewServer(http.HandlerFunc(s.handle))
	return s
}

func Env(name string) string {
	return map[string]string{
		"CHATWOOT_ACCOUNT_ID": strconv.Itoa(Account), "CHATWOOT_INBOX_ID": strconv.Itoa(Inbox),
		"CHATWOOT_READ_TOKEN": ReadToken, "CHATWOOT_BOT_TOKEN": BotToken, "CHATWOOT_TEST_PHONES": "62 98888-7777",
	}[name]
}

func (s *Server) AddConversation(id int64, inbox int, status, phone string, canReply bool, last int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.convs[id] = map[string]any{"id": id, "inbox_id": inbox, "status": status, "can_reply": canReply, "last_activity_at": last,
		"meta": map[string]any{
			"sender":   map[string]any{"name": "Ana Teste", "phone_number": phone, "email": "ana@exemplo.test"},
			"assignee": map[string]any{"access_token": "token-de-pessoa-que-nao-pode-sair"},
		}}
}

func (s *Server) SetConversation(id int64, key string, value any) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.convs[id][key] = value
}

// AddMessage põe uma mensagem (0 cliente, 1 loja, 2 aviso, 3 modelo) e devolve o número.
func (s *Server) AddMessage(conv int64, kind int, text string, at int64) int64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.add(conv, map[string]any{"message_type": kind, "content": text, "created_at": at, "private": false})
}

// AddRaw põe uma mensagem com os campos dados.
func (s *Server) AddRaw(conv int64, m map[string]any) int64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.add(conv, m)
}

func (s *Server) add(conv int64, m map[string]any) int64 {
	s.nextID++
	m["id"] = s.nextID
	s.messages[conv] = append(s.messages[conv], m)
	return s.nextID
}

// DropWrites aceita a mensagem e derruba a conexão sem responder.
func (s *Server) DropWrites(on bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.dropWrites = on
}

// Writes são as escritas recebidas.
func (s *Server) Writes() []Write {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]Write(nil), s.writes...)
}

func (s *Server) handle(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.Status != 0 {
		http.Error(w, `{"error":"corpo com +5562988887777"}`, s.Status)
		return
	}
	want := ReadToken
	if r.Method == http.MethodPost {
		want = BotToken
	}
	if r.Header.Get("Authorization") != "Bearer "+want {
		http.Error(w, "{}", http.StatusUnauthorized)
		return
	}
	path, ok := strings.CutPrefix(r.URL.Path, fmt.Sprintf("/api/v1/accounts/%d/conversations", Account))
	if !ok {
		http.NotFound(w, r)
		return
	}
	parts := strings.Split(strings.Trim(path, "/"), "/")
	if parts[0] == "" {
		s.list(w, r)
		return
	}
	id, _ := strconv.ParseInt(parts[0], 10, 64)
	conv, ok := s.convs[id]
	if !ok {
		http.NotFound(w, r)
		return
	}
	switch {
	case len(parts) == 1 && r.Method == http.MethodGet:
		reply(w, conv)
	case len(parts) == 2 && parts[1] == "messages" && r.Method == http.MethodGet:
		reply(w, map[string]any{"meta": map[string]any{}, "payload": s.page(id, r)})
	case len(parts) == 2 && r.Method == http.MethodPost:
		s.write(w, r, id, parts[1])
	default:
		http.NotFound(w, r)
	}
}

func (s *Server) list(w http.ResponseWriter, r *http.Request) {
	q, page := r.URL.Query(), 1
	if n, err := strconv.Atoi(q.Get("page")); err == nil {
		page = n
	}
	all := []map[string]any{}
	for id := int64(0); id < 2000; id++ {
		if c, ok := s.convs[id]; ok && c["status"] == q.Get("status") {
			all = append(all, c) // devolve também as de outra caixa: o cliente confere
		}
	}
	from, to := min((page-1)*25, len(all)), min(page*25, len(all))
	reply(w, map[string]any{"data": map[string]any{"meta": map[string]any{}, "payload": all[from:to]}})
}

func (s *Server) page(id int64, r *http.Request) []map[string]any {
	q, all := r.URL.Query(), s.messages[id]
	if raw := q.Get("after"); raw != "" {
		after, _ := strconv.ParseInt(raw, 10, 64)
		out := []map[string]any{}
		for _, m := range all {
			if m["id"].(int64) > after && len(out) < 100 {
				out = append(out, m)
			}
		}
		return out
	}
	older := all
	if raw := q.Get("before"); raw != "" {
		before, _ := strconv.ParseInt(raw, 10, 64)
		older = []map[string]any{}
		for _, m := range all {
			if m["id"].(int64) < before {
				older = append(older, m)
			}
		}
	} else if s.OldestFirst {
		return older[:min(20, len(older))]
	}
	return older[max(0, len(older)-20):]
}

func (s *Server) write(w http.ResponseWriter, r *http.Request, id int64, what string) {
	body := map[string]any{}
	_ = json.NewDecoder(r.Body).Decode(&body)
	s.writes = append(s.writes, Write{Path: r.URL.Path, Body: body})
	switch what {
	case "messages":
		private, _ := body["private"].(bool)
		m := map[string]any{"message_type": 1, "content": body["content"], "created_at": int64(1), "private": private && !s.PublicNote, "sender_type": "AgentBot"}
		if len(s.messages[id]) > 0 {
			m["created_at"] = s.messages[id][len(s.messages[id])-1]["created_at"]
		}
		s.add(id, m)
		if s.dropWrites {
			panic(http.ErrAbortHandler)
		}
		reply(w, m)
	case "toggle_status":
		if !s.StuckStatus {
			s.convs[id]["status"] = body["status"]
		}
		reply(w, map[string]any{"meta": map[string]any{}, "payload": map[string]any{"success": true, "current_status": s.convs[id]["status"], "conversation_id": id}})
	default:
		http.NotFound(w, r)
	}
}

func reply(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(v)
}
