package chatwoot

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"opdeals/internal/whatsapp"
)

// Leitura das conversas e nota interna. Responder o cliente é só em send.go.
const (
	EnvAccount = "CHATWOOT_ACCOUNT_ID"
	EnvInbox   = "CHATWOOT_INBOX_ID"
	// EnvReadToken é o token de um usuário separado, com papel de agente só nesta caixa:
	// a documentação não abre a lista e as mensagens ao robô.
	EnvReadToken = "CHATWOOT_READ_TOKEN"
	// EnvBotToken é o token do robô, que escreve.
	EnvBotToken = "CHATWOOT_BOT_TOKEN"
	// EnvTestPhones são os únicos telefones que este canal enxerga.
	EnvTestPhones = "CHATWOOT_TEST_PHONES"

	// DefaultBase é fixo no código: o token nunca vai para outro endereço por variável.
	DefaultBase = "https://app.chatwoot.com"

	// MaxTestPhones impede que a lista de teste vire atendimento de verdade.
	MaxTestPhones = 5
	MaxNote       = 2000

	maxReply     = 4 << 20
	maxListPages = 10
	maxMsgPages  = 15 // 20 por página, para trás
)

var (
	ErrOff        = errors.New("chatwoot desligado")
	ErrNotFound   = errors.New("conversa não encontrada")
	ErrNotPrivate = errors.New("a nota não voltou marcada como interna: confira a conversa no Chatwoot")
	ErrIncomplete = errors.New("não deu para ler a conversa inteira")
)

type Config struct {
	Account, Inbox      int64
	ReadToken, BotToken string
	TestPhones          map[string]bool
}

func ConfigFrom(getenv func(string) string) Config {
	id := func(name string) int64 {
		n, err := strconv.ParseInt(strings.TrimSpace(getenv(name)), 10, 64)
		if err != nil || n < 0 {
			return 0
		}
		return n
	}
	return Config{
		Account: id(EnvAccount), Inbox: id(EnvInbox),
		ReadToken:  strings.TrimSpace(getenv(EnvReadToken)),
		BotToken:   strings.TrimSpace(getenv(EnvBotToken)),
		TestPhones: testPhones(getenv(EnvTestPhones)),
	}
}

// testPhones: um número ruim ou número demais invalida a lista toda.
func testPhones(raw string) map[string]bool {
	out := map[string]bool{}
	for _, p := range strings.Split(raw, ",") {
		if strings.TrimSpace(p) == "" {
			continue
		}
		key := whatsapp.PhoneKey(p)
		if len(key) != 10 || key[0] == '0' {
			return nil
		}
		out[key] = true
	}
	if len(out) > MaxTestPhones {
		return nil
	}
	return out
}

func (c Config) CanRead() bool {
	return c.Account > 0 && c.Inbox > 0 && c.ReadToken != "" && len(c.TestPhones) > 0
}

func (c Config) CanNote() bool { return c.CanRead() && c.BotToken != "" }

// PhoneKeyOf devolve a chave do telefone de uma conversa, ou vazio. Só número do Brasil
// no formato completo: um número de fora não pode cair na chave de um daqui.
func PhoneKeyOf(phone string) string {
	if !strings.HasPrefix(strings.TrimSpace(phone), "+55") {
		return ""
	}
	if key := whatsapp.PhoneKey(phone); len(key) == 10 {
		return key
	}
	return ""
}

// Allowed diz se a conversa é desta caixa e de um telefone de teste.
func (c Config) Allowed(conv Conversation) bool {
	key := PhoneKeyOf(conv.Phone())
	return conv.ID > 0 && conv.Inbox == c.Inbox && key != "" && c.TestPhones[key]
}

// Conversation é o que se lê da conversa. A resposta do Chatwoot traz mais (até o
// token do atendente responsável); nada além disto é guardado.
type Conversation struct {
	ID           int64   `json:"id"`
	Inbox        int64   `json:"inbox_id"`
	Status       string  `json:"status"`
	CanReply     *bool   `json:"can_reply"`
	LastActivity float64 `json:"last_activity_at"`
	Meta         struct {
		Sender struct {
			Name  string `json:"name"`
			Phone string `json:"phone_number"`
		} `json:"sender"`
		Assignee struct {
			ID int64 `json:"id"`
		} `json:"assignee"`
	} `json:"meta"`
}

func (c Conversation) Phone() string { return c.Meta.Sender.Phone }

// Tipos de mensagem. A documentação da API dá os números 0 a 3 sem nome; estes são os
// do código do Chatwoot, ainda não vistos com conta real.
const (
	TypeIncoming = 0
	TypeOutgoing = 1
	TypeActivity = 2
	TypeTemplate = 3
)

type Message struct {
	ID          int64             `json:"id"`
	Content     string            `json:"content"`
	Type        *int              `json:"message_type"`
	Created     int64             `json:"created_at"`
	Private     bool              `json:"private"`
	Status      string            `json:"status"`
	SenderType  string            `json:"sender_type"`
	Attachments []json.RawMessage `json:"attachments"`
	Attachment  json.RawMessage   `json:"attachment"`
}

func (m Message) At() time.Time { return time.Unix(m.Created, 0) }

func (m Message) HasFile() bool {
	one := string(bytes.TrimSpace(m.Attachment))
	return len(m.Attachments) > 0 || (one != "" && one != "null" && one != "{}")
}

// FromCustomer só é verdade quando tudo confirma que veio do cliente.
func (m Message) FromCustomer() bool {
	return m.Type != nil && *m.Type == TypeIncoming && !m.Private && (m.SenderType == "" || m.SenderType == "Contact")
}

type Client struct {
	base string
	cfg  Config
	http *http.Client
}

func NewClient(base string, cfg Config) *Client {
	if base == "" {
		base = DefaultBase
	}
	return &Client{base: strings.TrimRight(base, "/"), cfg: cfg, http: &http.Client{
		Timeout: 15 * time.Second,
		// Redirecionamento levaria o token a outro lugar.
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

// call nunca põe no erro o corpo, o endereço ou o texto: erro vai para log e tela.
func (c *Client) call(ctx context.Context, method, token, path string, body, out any) error {
	var rd io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		if err != nil {
			return errors.New("chatwoot: pedido inválido")
		}
		rd = bytes.NewReader(data)
	}
	req, err := http.NewRequestWithContext(ctx, method, fmt.Sprintf("%s/api/v1/accounts/%d%s", c.base, c.cfg.Account, path), rd)
	if err != nil {
		return errors.New("chatwoot: pedido inválido")
	}
	req.Header.Set("Authorization", "Bearer "+token)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return errors.New("chatwoot: sem resposta")
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound {
		return ErrNotFound
	}
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("chatwoot respondeu %d", resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxReply+1))
	if err != nil || len(data) > maxReply {
		return errors.New("chatwoot: resposta incompleta")
	}
	if json.Unmarshal(data, out) != nil {
		return errors.New("chatwoot: resposta ilegível")
	}
	return nil
}

// Conversations lista as conversas permitidas numa situação (pending é a do robô).
func (c *Client) Conversations(ctx context.Context, status string) ([]Conversation, error) {
	if !c.cfg.CanRead() {
		return nil, ErrOff
	}
	out, seen := []Conversation{}, map[int64]bool{}
	for page := 1; page <= maxListPages; page++ {
		q := url.Values{"status": {status}, "assignee_type": {"all"}, "inbox_id": {strconv.FormatInt(c.cfg.Inbox, 10)}, "page": {strconv.Itoa(page)}}
		var resp struct {
			Data struct {
				Payload []Conversation `json:"payload"`
			} `json:"data"`
		}
		if err := c.call(ctx, http.MethodGet, c.cfg.ReadToken, "/conversations?"+q.Encode(), nil, &resp); err != nil {
			return nil, err
		}
		fresh := false
		for _, conv := range resp.Data.Payload {
			if seen[conv.ID] {
				continue
			}
			seen[conv.ID], fresh = true, true
			if conv.Status == status && c.cfg.Allowed(conv) {
				out = append(out, conv)
			}
		}
		if !fresh {
			return out, nil
		}
	}
	return nil, ErrIncomplete
}

// Conversation lê uma conversa. A de outra caixa ou outro telefone não existe.
func (c *Client) Conversation(ctx context.Context, id int64) (Conversation, error) {
	if !c.cfg.CanRead() {
		return Conversation{}, ErrOff
	}
	if id <= 0 {
		return Conversation{}, ErrNotFound
	}
	var conv Conversation
	if err := c.call(ctx, http.MethodGet, c.cfg.ReadToken, fmt.Sprintf("/conversations/%d", id), nil, &conv); err != nil {
		return Conversation{}, err
	}
	if conv.ID != id || !c.cfg.Allowed(conv) {
		return Conversation{}, ErrNotFound
	}
	return conv, nil
}

// Messages lê a conversa desde uma hora, em ordem. Se não der para chegar até lá,
// devolve erro em vez de uma parte.
func (c *Client) Messages(ctx context.Context, id int64, since time.Time) ([]Message, error) {
	if _, err := c.Conversation(ctx, id); err != nil {
		return nil, err
	}
	byID := map[int64]Message{}
	// add devolve se veio mensagem nova e se a leitura já passou de since.
	add := func(page []Message) (fresh, reached bool, err error) {
		for _, m := range page {
			if m.ID <= 0 || m.Created <= 0 {
				return false, false, ErrIncomplete
			}
			if _, ok := byID[m.ID]; !ok {
				byID[m.ID], fresh = m, true
			}
			reached = reached || m.At().Before(since)
		}
		return fresh, reached, nil
	}
	done := false
	for page, before := 0, int64(0); page < maxMsgPages && !done; page++ {
		got, err := c.page(ctx, id, "before", before)
		if err != nil {
			return nil, err
		}
		fresh, reached, err := add(got)
		if err != nil {
			return nil, err
		}
		done = reached || !fresh
		for mid := range byID {
			if before == 0 || mid < before {
				before = mid
			}
		}
	}
	if !done {
		return nil, ErrIncomplete
	}
	// A documentação não diz que a primeira página é a mais nova: confere para a frente,
	// para não deixar de fora a última mensagem (que pode ser do Jairo).
	for range maxMsgPages {
		newest := int64(0)
		for mid := range byID {
			newest = max(newest, mid)
		}
		if newest == 0 {
			return sorted(byID), nil
		}
		got, err := c.page(ctx, id, "after", newest)
		if err != nil {
			return nil, err
		}
		fresh, _, err := add(got)
		if err != nil {
			return nil, err
		}
		if !fresh {
			return sorted(byID), nil
		}
	}
	return nil, ErrIncomplete
}

func (c *Client) page(ctx context.Context, id int64, param string, mid int64) ([]Message, error) {
	path := fmt.Sprintf("/conversations/%d/messages", id)
	if mid > 0 {
		path += fmt.Sprintf("?%s=%d", param, mid)
	}
	var resp struct {
		Payload []Message `json:"payload"`
	}
	err := c.call(ctx, http.MethodGet, c.cfg.ReadToken, path, nil, &resp)
	return resp.Payload, err
}

func sorted(byID map[int64]Message) []Message {
	out := make([]Message, 0, len(byID))
	for _, m := range byID {
		out = append(out, m)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out
}

// noteBody é o corpo da mensagem. Note sempre manda private verdadeiro.
type noteBody struct {
	Content string `json:"content"`
	Type    string `json:"message_type"`
	Private bool   `json:"private"`
}

// Note escreve uma nota que só a equipe vê.
func (c *Client) Note(ctx context.Context, id int64, text string) error {
	if !c.cfg.CanNote() {
		return ErrOff
	}
	text = strings.TrimSpace(text)
	if text == "" || len([]rune(text)) > MaxNote {
		return errors.New("nota vazia ou longa demais")
	}
	if _, err := c.Conversation(ctx, id); err != nil {
		return err
	}
	var got struct {
		ID      int64 `json:"id"`
		Private *bool `json:"private"`
	}
	if err := c.call(ctx, http.MethodPost, c.cfg.BotToken, fmt.Sprintf("/conversations/%d/messages", id), noteBody{Content: text, Type: "outgoing", Private: true}, &got); err != nil {
		return err
	}
	if got.ID <= 0 || got.Private == nil || !*got.Private {
		return ErrNotPrivate
	}
	return nil
}
