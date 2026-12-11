package api

import (
	"context"
	"encoding/json"
	"net/http"
	"regexp"
	"strconv"
	"sync"
	"time"
)

const (
	creditTimeout = 8 * time.Second
	// A Arena pode gravar logo depois de a gente desistir de esperar.
	creditRetryAfter = 30 * time.Second
	creditKeep       = 24 * time.Hour
	creditLimit      = 2000
	// Fica neste servidor: a Arena não recebe.
	creditAttemptHeader = "X-Credit-Attempt"

	creditCodeReused = "Esse código de envio já foi usado em outro crédito. Confira o extrato."
)

var creditCode = regexp.MustCompile(`^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$`)

type arenaReply struct {
	status int
	body   []byte
	err    error
}

// entered: o lançamento existe. refused: a Arena disse não. O resto é incerto.
func (r arenaReply) entered() bool {
	return r.err == nil && r.status >= 200 && r.status < 300 && json.Valid(r.body)
}

func (r arenaReply) refused() bool {
	return r.err == nil && r.status >= 400 && r.status < 500 && r.status != http.StatusRequestTimeout
}

type creditEntry struct {
	content string
	attempt int
	done    chan struct{}
	reply   arenaReply
	ended   time.Time
}

// creditGuard manda cada tentativa de crédito à Arena uma vez só. O navegador reenvia
// sozinho quando a conexão cai, às vezes minutos depois, e a Arena credita cada envio.
// Para cada código só passa tentativa de número maior que a última; o resto é repetição e
// recebe a resposta guardada. Vive na memória: reiniciar o servidor esquece os códigos.
type creditGuard struct {
	mu      sync.Mutex
	entries map[string]*creditEntry
	now     func() time.Time
}

func (g *creditGuard) clock() time.Time {
	if g.now != nil {
		return g.now()
	}
	return time.Now()
}

func (g *creditGuard) send(code, content string, attempt int, post func() arenaReply) arenaReply {
	g.mu.Lock()
	now := g.clock()
	for k, e := range g.entries {
		if !e.ended.IsZero() && now.Sub(e.ended) >= creditKeep {
			delete(g.entries, k)
		}
	}
	e := g.entries[code]
	switch {
	case e == nil:
		if len(g.entries) >= creditLimit {
			g.mu.Unlock()
			return arenaRefusal(http.StatusTooManyRequests, "Foram muitos lançamentos em um dia. Nada foi lançado. Avise quem cuida do painel.")
		}
		if g.entries == nil {
			g.entries = map[string]*creditEntry{}
		}
		e = &creditEntry{content: content}
		g.entries[code] = e
	case e.content != content:
		g.mu.Unlock()
		return arenaRefusal(http.StatusConflict, creditCodeReused)
	case e.ended.IsZero():
		done := e.done
		g.mu.Unlock()
		<-done
		g.mu.Lock()
		defer g.mu.Unlock()
		return e.reply
	case e.reply.entered() || attempt <= e.attempt || (!e.reply.refused() && now.Sub(e.ended) < creditRetryAfter):
		defer g.mu.Unlock()
		return e.reply
	}
	e.attempt, e.ended, e.done = attempt, time.Time{}, make(chan struct{})
	e.reply = arenaReply{err: context.Canceled}
	g.mu.Unlock()

	defer func() {
		g.mu.Lock()
		e.ended = g.clock()
		close(e.done)
		g.mu.Unlock()
	}()
	reply := post()
	g.mu.Lock()
	e.reply = reply
	g.mu.Unlock()
	return reply
}

func arenaRefusal(status int, message string) arenaReply {
	body, _ := json.Marshal(map[string]string{"message": message})
	return arenaReply{status: status, body: body}
}

// creditContent separa o código do resto do pedido. Sem código, ok é falso.
func creditContent(body []byte) (code, content string, ok bool) {
	var fields map[string]any
	if json.Unmarshal(body, &fields) != nil || fields["requestId"] == nil {
		return "", "", false
	}
	code, _ = fields["requestId"].(string)
	delete(fields, "requestId")
	rest, _ := json.Marshal(fields)
	return code, string(rest), true
}

// sendCredit não cancela quando o navegador solta a conexão: o pedido já saiu, e só a
// resposta dele diz se o crédito entrou.
func (s *Server) sendCredit(r *http.Request, body []byte, post func(context.Context) arenaReply) arenaReply {
	code, content, ok := creditContent(body)
	if !ok {
		return post(r.Context())
	}
	if !creditCode.MatchString(code) {
		return arenaRefusal(http.StatusBadRequest, "Código de envio inválido. Recarregue a página e tente de novo.")
	}
	attempt, err := strconv.Atoi(r.Header.Get(creditAttemptHeader))
	if err != nil || attempt < 1 {
		attempt = 1
	}
	return s.credits.send(code, content, attempt, func() arenaReply {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), creditTimeout)
		defer cancel()
		return post(ctx)
	})
}
