// Package chatwoot é a entrada do canal oficial do WhatsApp pelo Chatwoot:
// recebe o aviso de mensagem nova (só número da conversa e hora), lê as conversas dos
// telefones de teste, escreve nota interna e, em modo teste, responde só a eles. Nunca
// guarda nem registra telefone, nome ou texto.
package chatwoot

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	// EnvSecret liga o recebimento. Sem ele a rota não existe.
	EnvSecret = "CHATWOOT_WEBHOOK_SECRET"
	// EnvChannel diz quem responde o WhatsApp.
	EnvChannel = "CANAL_WHATSAPP"

	MaxSkew  = 5 * time.Minute
	MaxBody  = 1 << 20
	maxWaits = 1000 // conversas esperando, as mais novas
	seenKeep = 30 * time.Minute
	settle   = 20 * time.Second // junta as mensagens seguidas da mesma pessoa
)

type Channel string

const (
	ChannelWeb      Channel = "web"
	ChannelChatwoot Channel = "chatwoot"
	ChannelTest     Channel = "teste"  // telefones de teste no Chatwoot, o resto no Web
	ChannelNone     Channel = "nenhum" // valor desconhecido: ninguém responde
)

// ChannelFrom lê quem responde. Vazio é o WhatsApp Web, como hoje. Só um dos dois pode
// responder, e valor desconhecido não libera nenhum.
func ChannelFrom(getenv func(string) string) Channel {
	switch strings.ToLower(strings.TrimSpace(getenv(EnvChannel))) {
	case "", string(ChannelWeb):
		return ChannelWeb
	case string(ChannelChatwoot):
		return ChannelChatwoot
	case string(ChannelTest):
		return ChannelTest
	}
	return ChannelNone
}

var (
	ErrSignature = errors.New("assinatura inválida")
	ErrStale     = errors.New("aviso fora do prazo")
)

// Verify confere X-Chatwoot-Signature: sha256=HMAC(segredo, timestamp + "." + corpo bruto).
func Verify(secret, signature, timestamp string, body []byte, now time.Time) error {
	if secret == "" {
		return ErrSignature
	}
	sec, err := strconv.ParseInt(timestamp, 10, 64)
	if err != nil {
		return ErrSignature
	}
	given, ok := strings.CutPrefix(signature, "sha256=")
	if !ok {
		return ErrSignature
	}
	got, err := hex.DecodeString(given)
	if err != nil {
		return ErrSignature
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(timestamp + "."))
	mac.Write(body)
	if !hmac.Equal(got, mac.Sum(nil)) {
		return ErrSignature
	}
	if d := now.Sub(time.Unix(sec, 0)); d > MaxSkew || d < -MaxSkew {
		return ErrStale
	}
	return nil
}

// Notice é o que interessa do aviso. O resto do corpo não é lido.
type Notice struct {
	Conversation int64
	Incoming     bool
}

type payload struct {
	Event        string          `json:"event"`
	MessageType  json.RawMessage `json:"message_type"`
	Private      bool            `json:"private"`
	Conversation struct {
		ID int64 `json:"id"`
	} `json:"conversation"`
}

// Parse lê o aviso. ok=false quando não é mensagem nova de cliente numa conversa.
func Parse(body []byte) (n Notice, ok bool, err error) {
	var p payload
	if err := json.Unmarshal(body, &p); err != nil {
		return Notice{}, false, errors.New("corpo ilegível") // o erro do json citaria o conteúdo
	}
	// A documentação mostra o tipo como texto no aviso e como número na API.
	kind := strings.Trim(string(p.MessageType), `"`)
	n = Notice{Conversation: p.Conversation.ID, Incoming: kind == "incoming" || kind == "0"}
	return n, p.Event == "message_created" && n.Incoming && !p.Private && n.Conversation > 0, nil
}

// Inbox guarda, só na memória, as conversas com mensagem nova. Reiniciar perde a
// lista: a rodada do Atendente continua olhando tudo a cada 10 minutos.
type Inbox struct {
	mu    sync.Mutex
	last  map[int64]time.Time
	first map[int64]time.Time
	seen  map[string]time.Time
}

func NewInbox() *Inbox {
	return &Inbox{last: map[int64]time.Time{}, first: map[int64]time.Time{}, seen: map[string]time.Time{}}
}

// Add guarda o aviso. O mesmo aviso entregue de novo não conta.
func (b *Inbox) Add(delivery string, conversation int64, now time.Time) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	for id, at := range b.seen {
		if now.Sub(at) > seenKeep {
			delete(b.seen, id)
		}
	}
	if delivery != "" {
		if _, dup := b.seen[delivery]; dup {
			return false
		}
		b.seen[delivery] = now
	}
	if _, ok := b.first[conversation]; !ok {
		if len(b.first) >= maxWaits {
			b.dropOldest()
		}
		b.first[conversation] = now
	}
	b.last[conversation] = now
	return true
}

func (b *Inbox) dropOldest() {
	var id int64
	var at time.Time
	for c, t := range b.first {
		if at.IsZero() || t.Before(at) {
			id, at = c, t
		}
	}
	delete(b.first, id)
	delete(b.last, id)
}

// Settled são as conversas que esperam, depois de a pessoa parar de escrever.
func (b *Inbox) Settled(now time.Time) []int64 {
	b.mu.Lock()
	defer b.mu.Unlock()
	out := []int64{}
	for c, at := range b.last {
		if now.Sub(at) >= settle {
			out = append(out, c)
		}
	}
	return out
}

// Waiting diz quantas conversas esperam e desde quando a mais antiga, depois de a
// pessoa parar de mandar mensagem por alguns segundos.
func (b *Inbox) Waiting(now time.Time) (count int, oldest time.Time) {
	b.mu.Lock()
	defer b.mu.Unlock()
	for c, at := range b.last {
		if now.Sub(at) < settle {
			continue
		}
		count++
		if f := b.first[c]; oldest.IsZero() || f.Before(oldest) {
			oldest = f
		}
	}
	return count, oldest
}

// Done tira a conversa lida da lista, a menos que tenha chegado mensagem depois da
// leitura.
func (b *Inbox) Done(conversation int64, readAt time.Time) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if at, ok := b.last[conversation]; ok && at.Before(readAt) {
		delete(b.last, conversation)
		delete(b.first, conversation)
	}
}
