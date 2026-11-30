package chatwoot

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"
)

// EnvMode: vazio ou rascunho não envia; teste envia só aos telefones de teste. Não
// existe ao_vivo: responder cliente por aqui depende de confirmar, com conta real, que
// a mensagem do Jairo no celular aparece na conversa. Até lá, qualquer outro valor
// recusa.
const (
	EnvMode   = "CHATWOOT_MODO"
	ModeDraft = "rascunho"
	ModeTest  = "teste"

	HumanQuiet     = 12 * time.Hour // silêncio depois de mensagem de pessoa
	ReplyWindow    = 24*time.Hour - 10*time.Minute
	BalloonsInARow = 2
	PerHour        = 6  // por conversa
	PerDay         = 30 // no canal todo: em 31 dias, 930, abaixo das 1.000 respostas grátis por mês da Meta
	MaxText        = 1000
)

// Tudo que impede o envio é motivo, para o Atendente seguir; erro é só falha de leitura.
type Outcome struct {
	Sent   bool   `json:"enviado"`
	Reason string `json:"motivo"`
}

func refuse(format string, args ...any) Outcome {
	return Outcome{Reason: fmt.Sprintf(format, args...)}
}

// For diz quem responde este telefone. Sempre um canal só, ou nenhum.
func (c Channel) For(key string, cfg Config) Channel {
	if c != ChannelTest {
		return c
	}
	if key != "" && cfg.TestPhones[key] {
		return ChannelChatwoot
	}
	return ChannelWeb
}

type Sender struct {
	Ledger *Ledger
	// Busy diz se o pós-venda está com este telefone no WhatsApp Web.
	Busy func(key string, now time.Time) (bool, error)
	mu   sync.Mutex
}

type SendInput struct {
	Conversation int64
	// LastSeen é a última mensagem do cliente que o Atendente leu.
	LastSeen int64
	Text     string
}

func CheckText(text string) (string, string) {
	text = strings.TrimSpace(text)
	switch {
	case text == "":
		return "", "texto vazio"
	case len([]rune(text)) > MaxText:
		return "", "texto longo demais"
	case strings.ContainsAny(text, "—–"):
		return "", "troque o travessão por vírgula ou ponto e tente de novo"
	}
	return text, ""
}

// Send confere tudo e envia na mesma chamada. Um envio por vez.
func (s *Sender) Send(ctx context.Context, c *Client, channel Channel, mode string, in SendInput, now time.Time) (Outcome, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	text, bad := CheckText(in.Text)
	if bad != "" {
		return refuse("%s", bad), nil
	}
	switch mode = strings.ToLower(strings.TrimSpace(mode)); mode {
	case "", ModeDraft, ModeTest:
	default:
		return refuse("modo do Chatwoot desconhecido: NÃO responda por aqui"), nil
	}
	if !c.cfg.CanNote() {
		return Outcome{}, ErrOff
	}
	conv, err := c.Conversation(ctx, in.Conversation)
	if err != nil {
		return Outcome{}, err
	}
	key := PhoneKeyOf(conv.Phone())
	if channel.For(key, c.cfg) != ChannelChatwoot {
		return refuse("quem responde este telefone não é o Chatwoot: NÃO responda por aqui"), nil
	}
	if out := conversationRefusal(conv); out != "" {
		return refuse("%s", out), nil
	}
	if s.Busy == nil {
		return Outcome{}, errors.New("sem como conferir o pós-venda")
	}
	if busy, err := s.Busy(key, now); err != nil {
		return Outcome{}, errors.New("não deu para conferir o pós-venda")
	} else if busy {
		return refuse("o pós-venda está com este telefone no WhatsApp Web: NÃO responda por aqui"), nil
	}
	msgs, err := c.Messages(ctx, in.Conversation, now.Add(-24*time.Hour))
	if err != nil {
		return Outcome{}, err
	}
	sent, err := s.Ledger.All()
	if err != nil {
		return Outcome{}, err
	}
	if out := messagesRefusal(msgs, sent, in, text, now); out != "" {
		return refuse("%s", out), nil
	}
	if mode != ModeTest {
		return refuse("modo rascunho: NÃO foi enviado. Deixe o texto como nota interna e siga"), nil
	}
	if err := s.Ledger.Reserve(in.Conversation, now); err != nil {
		return Outcome{}, err
	}
	const unsure = "não sei se a mensagem saiu: NÃO mande de novo, passe a conversa para o Jairo"
	id, err := c.reply(ctx, in.Conversation, text)
	if err != nil || s.Ledger.Confirm(in.Conversation, id) != nil {
		return refuse(unsure), nil
	}
	return Outcome{Sent: true, Reason: "enviado"}, nil
}

func conversationRefusal(conv Conversation) string {
	switch {
	case conv.Status != "pending":
		return "a conversa está com uma pessoa (situação não é pendente): NÃO responda"
	case conv.Meta.Assignee.ID != 0:
		return "a conversa tem uma pessoa responsável: NÃO responda"
	case conv.CanReply == nil || !*conv.CanReply:
		return "fora da janela de 24 horas: só modelo pago, e não há modelo liberado"
	}
	return ""
}

// messagesRefusal olha a conversa. Em dúvida, recusa.
func messagesRefusal(msgs []Message, sent []Sent, in SendInput, text string, now time.Time) string {
	mine, hour, day := map[int64]bool{}, 0, 0
	for _, s := range sent {
		age := now.Sub(s.At)
		if s.Conversation == in.Conversation {
			mine[s.Message] = s.Message != 0
			if s.Message == 0 && age < HumanQuiet {
				return "um envio anterior ficou sem confirmação: NÃO responda, passe para o Jairo"
			}
			if age < time.Hour {
				hour++
			}
		}
		if age < 24*time.Hour {
			day++
		}
	}
	var last Message
	row := 0
	for _, m := range msgs {
		switch {
		case m.Private:
		case m.FromCustomer():
			last, row = m, 0
		case m.Type != nil && *m.Type == TypeActivity && m.SenderType == "":
		case mine[m.ID]:
			row++
			if m.Content == text && now.Sub(m.At()) < 10*time.Minute {
				return "este texto acabou de ser enviado: NÃO repita"
			}
		case now.Sub(m.At()) < HumanQuiet:
			return "o Jairo está cuidando desta conversa: NÃO responda"
		default:
			row = 0
		}
	}
	switch {
	case last.ID == 0 || now.Sub(last.At()) > ReplyWindow:
		return "sem mensagem do cliente nas últimas 24 horas: NÃO responda"
	case last.ID != in.LastSeen:
		return "chegou mensagem nova: leia a conversa de novo antes de responder"
	case row >= BalloonsInARow:
		return "já foram 2 balões seguidos: espere o cliente"
	case hour >= PerHour:
		return "limite de mensagens nesta conversa por hora: passe para o Jairo"
	case day >= PerDay:
		return "limite de mensagens do dia neste canal: pare de responder por aqui"
	}
	return ""
}

// reply é a única função que escreve para o cliente. Só Send a chama. Não há campo de
// modelo: fora da janela não sai nada pago.
func (c *Client) reply(ctx context.Context, id int64, text string) (int64, error) {
	var got struct {
		ID      int64 `json:"id"`
		Private *bool `json:"private"`
	}
	body := noteBody{Content: text, Type: "outgoing", Private: false}
	if err := c.call(ctx, http.MethodPost, c.cfg.BotToken, fmt.Sprintf("/conversations/%d/messages", id), body, &got); err != nil {
		return 0, err
	}
	if got.ID <= 0 || (got.Private != nil && *got.Private) {
		return 0, errors.New("chatwoot: envio sem confirmação")
	}
	return got.ID, nil
}

// Human passa a conversa para uma pessoa: o robô só fala em pending.
func (c *Client) Human(ctx context.Context, id int64) error {
	if !c.cfg.CanNote() {
		return ErrOff
	}
	if _, err := c.Conversation(ctx, id); err != nil {
		return err
	}
	var got struct {
		Payload struct {
			Status string `json:"current_status"`
		} `json:"payload"`
	}
	if err := c.call(ctx, http.MethodPost, c.cfg.BotToken, fmt.Sprintf("/conversations/%d/toggle_status", id), map[string]string{"status": "open"}, &got); err != nil {
		return err
	}
	if got.Payload.Status != "open" {
		return errors.New("a conversa não ficou aberta para uma pessoa")
	}
	return nil
}
