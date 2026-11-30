package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"opdeals/internal/publishq"
)

// Lote semanal de posts (pedido do CEO, 28/11/2026, no modelo do lote de anúncios).
// O Jairo escreve uma frase por semana no chat do CEO, com teto, formatos, canais e
// prazo; aprovar_lote_posts confere a frase no OpenBot e guarda o lote. Um post que
// cabe na frase sai aprovado sem código; o que não cabe pede código como antes.
//   - Só conta frase escrita pelo próprio Jairo, inteira e no começo da mensagem.
//   - Cada aprovação fica no ticket e em publicacoes.log.
//   - O post precisa de 1 hora de antecedência, para dar tempo de rejeitar.
//   - rejeitar_post_do_lote tira da fila o que ainda não começou a ser postado;
//     parar_lote_posts encerra o lote. As duas só param: não precisam de frase.
//   - Nada aqui apaga post do Instagram ou do TikTok.

const (
	postLoteFile    = "lotes-posts.json"
	postLoteLock    = "lotes-posts.lock"
	postLoteMax     = 30            // teto absoluto da frase
	postLoteMinLead = 1 * time.Hour // tempo mínimo para rejeitar antes de sair
)

var (
	postLoteHead    = regexp.MustCompile(`(?i)^\s*aprovo os posts da semana de (\d{1,2})/(\d{1,2}) a (\d{1,2})/(\d{1,2})\s*:\s*at[ée] (\d{1,3}) posts?\b`)
	postLoteFormats = regexp.MustCompile(`(?i)\bformatos?\s*:\s*([^.\n;]+)`)
	postLoteChans   = regexp.MustCompile(`(?i)\bcana(?:l|is)\s*:\s*([^.\n;]+)`)
	postLoteUntil   = regexp.MustCompile(`(?i)\bprazo\s*:\s*(?:at[ée]\s+)?(\d{1,2})/(\d{1,2})(?:\s+[àa]s\s+(\d{1,2})(?:h|:)(\d{2})?h?)?`)
	postLoteTalk    = regexp.MustCompile(`(?i)\blote\b|\bposts? da semana\b`)
	listSplit       = regexp.MustCompile(`(?i)\s*,\s*|\s+e\s+`)
)

type postLote struct {
	ID        string    `json:"id"` // a segunda-feira, AAAA-MM-DD
	From      string    `json:"de"`
	Until     time.Time `json:"prazo"` // último horário de publicação que o lote cobre
	To        string    `json:"ate"`
	Max       int       `json:"teto"`
	Formats   []string  `json:"formatos"`
	Channels  []string  `json:"canais"`
	MessageID string    `json:"mensagem"`
	Phrase    string    `json:"frase"`
	SavedAt   time.Time `json:"gravado_em"`
	StoppedAt time.Time `json:"parado_em,omitzero"`
	StopWhy   string    `json:"parado_por,omitempty"`
	// Continuous é a semana de um lote contínuo; nunca vai para o arquivo semanal.
	Continuous bool `json:"-"`
}

func (l postLote) start() time.Time {
	t, _ := time.ParseInLocation("2006-01-02", l.From, saoPaulo)
	return t
}

func (l postLote) label() string {
	to, _ := time.ParseInLocation("2006-01-02", l.To, saoPaulo)
	return l.start().Format("02/01") + " a " + to.Format("02/01")
}

func (l postLote) covers(when time.Time) bool {
	return !when.Before(l.start()) && !when.After(l.Until)
}

// nearestDay lê DD/MM no ano mais perto de agora.
func nearestDay(d, m string, now time.Time) (time.Time, bool) {
	dd, _ := strconv.Atoi(d)
	mm, _ := strconv.Atoi(m)
	best := time.Time{}
	for _, y := range []int{now.Year() - 1, now.Year(), now.Year() + 1} {
		t := time.Date(y, time.Month(mm), dd, 0, 0, 0, 0, saoPaulo)
		if t.Day() != dd || int(t.Month()) != mm {
			continue
		}
		if best.IsZero() || absDur(t.Sub(now)) < absDur(best.Sub(now)) {
			best = t
		}
	}
	return best, !best.IsZero()
}

func wordsIn(raw string, allowed map[string]string) ([]string, error) {
	seen := map[string]bool{}
	var out []string
	for _, w := range listSplit.Split(strings.TrimSpace(raw), -1) {
		w = strings.ToLower(strings.TrimSpace(w))
		if w == "" {
			continue
		}
		v, ok := allowed[w]
		if !ok {
			return nil, fmt.Errorf("%q não é aceito na frase", w)
		}
		if !seen[v] {
			seen[v] = true
			out = append(out, v)
		}
	}
	if len(out) == 0 {
		return nil, errors.New("lista vazia na frase")
	}
	return out, nil
}

const postLoteShape = `"Aprovo os posts da semana de DD/MM a DD/MM: até N posts. Formatos: post, carrossel, reels. Canais: Instagram e TikTok. Prazo: até DD/MM às HHh."`

func parsePostLote(text string, now time.Time) (postLote, error) {
	m := postLoteHead.FindStringSubmatch(text)
	switch {
	case m == nil:
		return postLote{}, errors.New("a frase não segue o formato " + postLoteShape)
	case strings.Count(strings.ToLower(text), "aprovo os posts da semana") > 1:
		return postLote{}, errors.New("a frase tem mais de uma semana: um lote por frase")
	case negativeWords.MatchString(text):
		return postLote{}, errors.New("a frase tem negação (não, rejeito, cancela...): não vale como aprovação")
	}
	from, ok1 := nearestDay(m[1], m[2], now)
	to, ok2 := nearestDay(m[3], m[4], now)
	if !ok1 || !ok2 {
		return postLote{}, errors.New("data inválida na frase")
	}
	if from.Weekday() != time.Monday || !to.Equal(from.AddDate(0, 0, 6)) {
		return postLote{}, errors.New("a semana do lote vai de segunda a domingo")
	}
	end := to.AddDate(0, 0, 1).Add(-time.Minute)
	if end.Before(now) {
		return postLote{}, errors.New("a semana da frase já passou")
	}
	n, _ := strconv.Atoi(m[5])
	if n < 1 || n > postLoteMax {
		return postLote{}, fmt.Errorf("o teto do lote vai de 1 a %d posts", postLoteMax)
	}
	formats, channels, err := postLoteLists(text)
	if err != nil {
		return postLote{}, err
	}
	u := postLoteUntil.FindStringSubmatch(text)
	if u == nil {
		return postLote{}, errors.New(`falta "Prazo: até DD/MM às HHh" na frase`)
	}
	day, ok := nearestDay(u[1], u[2], now)
	if !ok {
		return postLote{}, errors.New("prazo inválido na frase")
	}
	until := day.AddDate(0, 0, 1).Add(-time.Minute)
	if u[3] != "" {
		h, _ := strconv.Atoi(u[3])
		mi, _ := strconv.Atoi(u[4])
		if h > 23 || mi > 59 {
			return postLote{}, errors.New("horário do prazo inválido na frase")
		}
		until = day.Add(time.Duration(h)*time.Hour + time.Duration(mi)*time.Minute)
	}
	if until.Before(from) || until.After(end) {
		return postLote{}, errors.New("o prazo precisa cair dentro da semana da frase")
	}
	if until.Before(now) {
		return postLote{}, errors.New("o prazo da frase já passou")
	}
	return postLote{ID: from.Format("2006-01-02"), From: from.Format("2006-01-02"), To: to.Format("2006-01-02"), Until: until,
		Max: n, Formats: formats, Channels: channels}, nil
}

// postLoteLists lê os formatos e os canais da frase, iguais nas duas formas do lote.
func postLoteLists(text string) (formats, channels []string, err error) {
	f := postLoteFormats.FindStringSubmatch(text)
	c := postLoteChans.FindStringSubmatch(text)
	switch {
	case f == nil:
		return nil, nil, errors.New(`falta "Formatos: ..." na frase`)
	case c == nil:
		return nil, nil, errors.New(`falta "Canais: ..." na frase`)
	}
	formats, err = wordsIn(f[1], map[string]string{"post": "post", "posts": "post", "carrossel": "carrossel", "carrosséis": "carrossel", "carrosseis": "carrossel", "reels": "reels"})
	if err != nil {
		return nil, nil, fmt.Errorf("formatos: %v", err)
	}
	channels, err = wordsIn(c[1], map[string]string{"instagram": "instagram", "tiktok": "tiktok"})
	if err != nil {
		return nil, nil, fmt.Errorf("canais: %v", err)
	}
	if !hasCode(channels, "instagram") {
		return nil, nil, errors.New("o lote precisa do Instagram: o TikTok só repete peça do Instagram")
	}
	return formats, channels, nil
}

// withPostLoteLock serializa quem grava lote ou gasta vaga: são vários processos.
func (a *app) withPostLoteLock(fn func() error) error {
	if err := os.MkdirAll(a.cfg.DataDir, 0o755); err != nil {
		return err
	}
	f, err := os.OpenFile(filepath.Join(a.cfg.DataDir, postLoteLock), os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return err
	}
	defer f.Close()
	if err := syscall.Flock(int(f.Fd()), syscall.LOCK_EX); err != nil {
		return err
	}
	return fn()
}

func (a *app) loadPostLotes() ([]postLote, error) {
	data, err := os.ReadFile(filepath.Join(a.cfg.DataDir, postLoteFile))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var all []postLote
	if err := json.Unmarshal(data, &all); err != nil {
		return nil, fmt.Errorf("%s: %v", postLoteFile, err)
	}
	return all, nil
}

func (a *app) savePostLotes(all []postLote) error {
	data, err := json.MarshalIndent(all, "", "  ")
	if err != nil {
		return err
	}
	tmp := filepath.Join(a.cfg.DataDir, postLoteFile+".tmp")
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(a.cfg.DataDir, postLoteFile))
}

// postLoteFor é o lote que vale para o horário do post. A frase da semana manda na
// semana dela; sem ela, vale o contínuo. Semana parada só volta pelo contínuo se a
// frase contínua é mais nova que a parada. why diz por que o contínuo não vale.
func (a *app) postLoteFor(ctx context.Context, when time.Time) (l *postLote, why string, err error) {
	all, err := a.loadPostLotes()
	if err != nil {
		return nil, "", err
	}
	for i := range all {
		if from := all[i].start(); !when.Before(from) && when.Before(from.AddDate(0, 0, 7)) {
			l = &all[i]
		}
	}
	if l != nil && l.StoppedAt.IsZero() {
		return l, "", nil
	}
	c, err := a.loadContLote()
	if err != nil || c == nil {
		return l, "", err
	}
	if l != nil && c.MessageAt <= l.StoppedAt.UTC().Format("2006-01-02T15:04:05.000Z") {
		return l, "", nil
	}
	if why, err := a.contRefusal(ctx, c, when); err != nil || why != "" {
		return nil, why, err
	}
	w := c.week(when)
	return &w, "", nil
}

// postLoteUsed conta as vagas gastas: post do Instagram e repetição no TikTok.
// Rejeitar depois não devolve a vaga.
func (a *app) postLoteUsed(id string) (int, error) {
	tickets, err := a.loadTickets()
	if err != nil {
		return 0, err
	}
	n := 0
	for _, t := range tickets {
		if t.PostLote == id {
			n++
			if t.TikTok != "" || t.TikTokSlot {
				n++
			}
		}
	}
	return n, nil
}

// postLoteRefusal diz por que uma publicação não cabe no lote ("" = cabe).
// held são vagas que esta mesma publicação já gastou (nova tentativa).
func (a *app) postLoteRefusal(l *postLote, channel, format string, when time.Time, held int) (string, error) {
	switch {
	case l == nil:
		return "não há lote de posts para essa semana", nil
	case !l.StoppedAt.IsZero():
		return "o lote " + l.label() + " foi parado", nil
	case !hasCode(l.Channels, channel):
		return "o canal " + channel + " não está na frase do lote", nil
	case !hasCode(l.Formats, format):
		return "o formato " + format + " não está na frase do lote", nil
	case !l.covers(when):
		return fmt.Sprintf("o horário passa do prazo do lote (%s)", l.Until.In(saoPaulo).Format("02/01 15:04")), nil
	case when.Sub(a.now()) < postLoteMinLead:
		return "sai em menos de 1 hora, sem tempo de rejeitar", nil
	}
	used, err := a.postLoteUsed(l.ID)
	if err != nil {
		return "", err
	}
	if used-held >= l.Max {
		return fmt.Sprintf("o lote %s já usou as %d vagas", l.label(), l.Max), nil
	}
	return "", nil
}

// approveByPostLote aprova o post recém-pedido se ele cabe na frase. A vaga é
// gravada antes de aprovar: falha no meio gasta vaga, nunca passa do teto.
func (a *app) approveByPostLote(ctx context.Context, created publishq.Item, ticket *chatTicket) (ok bool, why string, err error) {
	err = a.withPostLoteLock(func() error {
		l, refused, err := a.postLoteFor(ctx, created.PostAt)
		if err != nil || l == nil {
			why = refused
			return err
		}
		if why, err = a.postLoteRefusal(l, created.Channel, created.Format, created.PostAt, 0); err != nil || why != "" {
			return err
		}
		ticket.PostLote = l.ID
		if err := a.saveTicket(*ticket); err != nil {
			return err
		}
		if err := a.selfApprove(ctx, created); err != nil {
			return err
		}
		ok = true
		ticket.Decided, ticket.MessageID, ticket.DecidedAt = "aprovar", l.MessageID, a.now()
		ticket.Phrase = fmt.Sprintf("lote de posts %s: %s", l.label(), l.Phrase)
		if err := a.saveTicket(*ticket); err != nil {
			return fmt.Errorf("post %s aprovado pelo lote, mas não gravei o registro: %v", created.ID, err)
		}
		used, err := a.postLoteUsed(l.ID)
		if err != nil {
			return err
		}
		a.logLine(fmt.Sprintf("aprovar pelo lote de posts %s (mensagem %s) %s %s %s para %s; vagas %d de %d", l.label(), l.MessageID,
			created.ID, created.Channel, created.Format, created.PostAt.In(saoPaulo).Format("02/01 15:04"), used, l.Max))
		return nil
	})
	return ok, why, err
}

// takeTikTokSlot gasta a vaga do TikTok de uma peça que o lote aprovou. Peça
// aprovada uma a uma pelo Jairo segue como antes, sem lote.
func (a *app) takeTikTokSlot(ctx context.Context, ticket *chatTicket, format string, when time.Time) error {
	if ticket.PostLote == "" {
		return nil
	}
	return a.withPostLoteLock(func() error {
		l, refused, err := a.postLoteFor(ctx, when)
		if err != nil {
			return err
		}
		if refused != "" {
			return fmt.Errorf("a peça %s foi aprovada pelo lote e o TikTok dela não cabe: %s", ticket.Code, refused)
		}
		if l != nil && l.ID != ticket.PostLote {
			l = nil
		}
		held := 0
		if ticket.TikTokSlot {
			held = 1
		}
		why, err := a.postLoteRefusal(l, "tiktok", format, when, held)
		if err != nil {
			return err
		}
		if why != "" {
			return fmt.Errorf("a peça %s foi aprovada pelo lote e o TikTok dela não cabe: %s", ticket.Code, why)
		}
		ticket.TikTokSlot = true
		return a.saveTicket(*ticket)
	})
}

type postLoteInput struct {
	MensagemID string `json:"mensagem_id,omitempty" jsonschema:"opcional: o id da mensagem do Jairo; sem ele, vale a última frase de lote de posts dele nas últimas 72 horas"`
	SoConferir bool   `json:"so_conferir,omitempty" jsonschema:"true: só confere a frase, sem gravar o lote"`
}

type postLoteOutput struct {
	Semana   string   `json:"semana"`
	Continuo bool     `json:"continuo,omitempty"`
	Teto     int      `json:"teto"`
	Usados   int      `json:"usados"`
	Formatos []string `json:"formatos"`
	Canais   []string `json:"canais"`
	Prazo    string   `json:"prazo"`
	Parado   string   `json:"parado,omitempty"`
	Frase    string   `json:"frase_do_jairo"`
	Gravado  bool     `json:"gravado"`
	Proximo  string   `json:"proximo,omitempty"`
}

func (a *app) postLoteView(l postLote) (postLoteOutput, error) {
	used, err := a.postLoteUsed(l.ID)
	out := postLoteOutput{Semana: l.label(), Continuo: l.Continuous, Teto: l.Max, Usados: used, Formatos: l.Formats, Canais: l.Channels,
		Prazo: l.Until.In(saoPaulo).Format("02/01/2006 15:04"), Frase: l.Phrase}
	if !l.StoppedAt.IsZero() {
		out.Parado = l.StoppedAt.In(saoPaulo).Format("02/01 15:04") + ": " + l.StopWhy
	}
	return out, err
}

func (a *app) addPostLoteTools(s *mcp.Server) {
	mcp.AddTool(s, &mcp.Tool{
		Name: "aprovar_lote_posts",
		Description: "Para o CEO Collecta. Grava os posts da semana que o Jairo aprovou de uma vez, conferindo a frase dele no chat do OpenBot (agente, rotina ou repasse não vale). A mensagem precisa começar com: " + postLoteShape +
			" Ou, para valer até ele mandar parar, com teto por semana: " + contLoteShape + " A semana vai de segunda a domingo e o teto conta Instagram e TikTok. Post que cabe na frase sai aprovado sem código, com pelo menos 1 hora de antecedência; o resto continua com código. Não vale para anúncio nem story.",
	}, a.toolPostLote)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "parar_lote_posts",
		Description: "Para o CEO Collecta. Encerra o lote de posts da semana e o contínuo: nada novo sai sem código. Não mexe no que já foi aprovado (use rejeitar_post_do_lote). Só volta com uma frase nova do Jairo.",
	}, a.toolStopPostLote)
	mcp.AddTool(s, &mcp.Tool{
		Name:        "rejeitar_post_do_lote",
		Description: "Para o CEO Collecta. Tira da fila um post aprovado pelo lote que ainda não começou a ser postado, e a repetição dele no TikTok. Não apaga post que já saiu.",
	}, a.toolRejectPostLote)
}

func (a *app) toolPostLote(ctx context.Context, _ *mcp.CallToolRequest, in postLoteInput) (*mcp.CallToolResult, postLoteOutput, error) {
	chats, on := a.chatApprovers()
	if !on {
		return nil, postLoteOutput{}, errors.New("a aprovação pelo chat está desligada: o lote só vale com ela ligada")
	}
	msgs, err := a.readChat(ctx, chats, a.now().Add(-chatWindow))
	if err != nil {
		return nil, postLoteOutput{}, err
	}
	var pick *chatMsg
	for i := range msgs {
		m := msgs[i]
		if m.human() && (postLoteHead.MatchString(m.Text) || contLoteHead.MatchString(m.Text)) && (in.MensagemID == "" || m.ID == in.MensagemID) && (pick == nil || m.At >= pick.At) {
			pick = &msgs[i]
		}
	}
	if pick == nil {
		return nil, postLoteOutput{}, errors.New("não achei frase de lote de posts escrita pelo Jairo no chat do CEO nas últimas 72 horas. Formato: " + postLoteShape + " ou " + contLoteShape)
	}
	for _, m := range msgs {
		if m.human() && m.At > pick.At && (postLoteHead.MatchString(m.Text) || contLoteHead.MatchString(m.Text) || (postLoteTalk.MatchString(m.Text) && negativeWords.MatchString(m.Text))) {
			return nil, postLoteOutput{}, fmt.Errorf("depois dessa frase o Jairo escreveu outra sobre o lote, e vale a última. Frase: %q", m.Text)
		}
	}
	if contLoteHead.MatchString(pick.Text) {
		var newer []chatMsg
		for _, m := range msgs {
			if m.At > pick.At {
				newer = append(newer, m)
			}
		}
		out, err := a.recordCont(ctx, *pick, newer, in.SoConferir)
		return nil, out, err
	}
	l, err := parsePostLote(pick.Text, a.now())
	if err != nil {
		return nil, postLoteOutput{}, fmt.Errorf("%v. Frase: %q", err, pick.Text)
	}
	l.MessageID, l.Phrase, l.SavedAt = pick.ID, pick.Text, a.now()
	if !in.SoConferir {
		err = a.withPostLoteLock(func() error {
			all, err := a.loadPostLotes()
			if err != nil {
				return err
			}
			kept := []postLote{l}
			for _, x := range all {
				if x.ID != l.ID {
					kept = append(kept, x)
					continue
				}
				if !x.StoppedAt.IsZero() && (x.MessageID == l.MessageID || pick.At <= x.StoppedAt.UTC().Format("2006-01-02T15:04:05.000Z")) {
					return errors.New("esse lote foi parado: só volta com uma frase nova do Jairo")
				}
			}
			return a.savePostLotes(kept)
		})
		if err != nil {
			return nil, postLoteOutput{}, err
		}
		a.logLine(fmt.Sprintf("lote de posts %s gravado: até %d, formatos %s, canais %s, prazo %s (mensagem %s)", l.label(), l.Max,
			strings.Join(l.Formats, "+"), strings.Join(l.Channels, "+"), l.Until.In(saoPaulo).Format("02/01 15:04"), l.MessageID))
	}
	out, err := a.postLoteView(l)
	if err != nil {
		return nil, postLoteOutput{}, err
	}
	out.Gravado = !in.SoConferir
	out.Proximo = "frase conferida; o lote não foi gravado"
	if out.Gravado {
		out.Proximo = "lote gravado. Post que cabe na frase sai sem código; esperando_jairo mostra as vagas e os posts aprovados por ele. Para tirar um da fila, rejeitar_post_do_lote; para encerrar, parar_lote_posts."
	}
	return nil, out, nil
}

type stopPostLoteInput struct {
	Motivo string `json:"motivo" jsonschema:"uma linha: por que parar"`
}

func (a *app) toolStopPostLote(_ context.Context, _ *mcp.CallToolRequest, in stopPostLoteInput) (*mcp.CallToolResult, okOutput, error) {
	why := cleanLine(in.Motivo)
	if why == "" {
		return nil, okOutput{}, errors.New("motivo vazio")
	}
	var stopped []string
	err := a.withPostLoteLock(func() error {
		all, err := a.loadPostLotes()
		if err != nil {
			return err
		}
		for i := range all {
			if all[i].StoppedAt.IsZero() && !all[i].Until.Before(a.now()) {
				all[i].StoppedAt, all[i].StopWhy = a.now(), why
				stopped = append(stopped, all[i].label())
			}
		}
		c, err := a.loadContLote()
		if err != nil {
			return err
		}
		if len(stopped) > 0 {
			if err := a.savePostLotes(all); err != nil {
				return err
			}
		}
		if c != nil && c.StoppedAt.IsZero() {
			c.StoppedAt, c.StopWhy = a.now(), why
			if err := a.saveContLote(*c); err != nil {
				return err
			}
			stopped = append(stopped, "contínuo")
		}
		if len(stopped) == 0 {
			return errors.New("não há lote de posts valendo")
		}
		return nil
	})
	if err != nil {
		return nil, okOutput{}, err
	}
	a.logLine(fmt.Sprintf("lote de posts parado %s: %s", strings.Join(stopped, ", "), why))
	return nil, okOutput{OK: true, Status: "parado: " + strings.Join(stopped, ", ")}, nil
}

type rejectPostLoteInput struct {
	Codigo string `json:"codigo" jsonschema:"o código de 6 letras do post (esperando_jairo mostra)"`
	Motivo string `json:"motivo" jsonschema:"uma linha: por que sai da fila"`
}

func (a *app) toolRejectPostLote(ctx context.Context, _ *mcp.CallToolRequest, in rejectPostLoteInput) (*mcp.CallToolResult, okOutput, error) {
	code, why := strings.ToUpper(strings.TrimSpace(in.Codigo)), cleanLine(in.Motivo)
	if why == "" {
		return nil, okOutput{}, errors.New("motivo vazio")
	}
	var done []string
	err := a.withPostLoteLock(func() error {
		tickets, err := a.loadTickets()
		if err != nil {
			return err
		}
		var t *chatTicket
		for i := range tickets {
			if tickets[i].Kind == kindPost && tickets[i].Code == code && tickets[i].PostLote != "" {
				t = &tickets[i]
			}
		}
		if t == nil {
			return fmt.Errorf("nenhum post aprovado pelo lote com o código %q", in.Codigo)
		}
		var errs []error
		for _, id := range []string{t.ID, t.TikTok} {
			if id == "" {
				continue
			}
			if err := a.call(ctx, http.MethodPost, "/api/publish/"+url.PathEscape(id)+"/revoke", map[string]string{"reason": why}, nil); err != nil {
				errs = append(errs, fmt.Errorf("%s não saiu da fila (já saiu, está saindo ou o painel recusou): %w", id, err))
				continue
			}
			done = append(done, id)
		}
		if hasCode(done, t.ID) {
			t.Decided, t.DecidedAt = "rejeitar", a.now()
			if err := a.saveTicket(*t); err != nil {
				errs = append(errs, err)
			}
		}
		return errors.Join(errs...)
	})
	for _, id := range done {
		a.logLine(fmt.Sprintf("rejeitado do lote de posts %s (%s): %s", id, code, why))
	}
	if err != nil {
		return nil, okOutput{}, err
	}
	return nil, okOutput{OK: true, Status: "fora da fila: " + strings.Join(done, ", ")}, nil
}

// fillPostLotes mostra ao CEO os lotes valendo e o que eles aprovaram.
func (a *app) fillPostLotes(ctx context.Context, out *waitingOutput) error {
	all, err := a.loadPostLotes()
	if err != nil {
		return err
	}
	live := map[string]bool{}
	for _, l := range all {
		if l.Until.Before(a.now()) {
			continue
		}
		v, err := a.postLoteView(l)
		if err != nil {
			return err
		}
		v.Gravado = true
		out.LotePosts = append(out.LotePosts, v)
		live[l.ID] = true
	}
	// O contínuo é conferido aqui também: se o Jairo mandou parar, o CEO vê a frase que
	// derrubou no mesmo dia, sem esperar o próximo post.
	var c *contLote
	why := ""
	err = a.withPostLoteLock(func() error {
		var err error
		if c, err = a.loadContLote(); err != nil || c == nil {
			return err
		}
		why, err = a.contRefusal(ctx, c, a.now())
		return err
	})
	if err != nil {
		return err
	}
	if c != nil {
		w := c.week(a.now())
		v, err := a.postLoteView(w)
		if err != nil {
			return err
		}
		v.Gravado = true
		switch {
		case v.Parado != "":
			v.Proximo = "o lote contínuo está parado (" + v.Parado + "). Conte ao Jairo hoje, com essas palavras; só volta com uma frase nova dele."
		case why != "":
			v.Proximo = "o lote contínuo não está valendo: " + why
		}
		out.LotePosts = append(out.LotePosts, v)
		live[w.ID], live[c.week(a.now().Add(contHorizon)).ID] = true, true
	}
	tickets, err := a.loadTickets()
	if err != nil {
		return err
	}
	for _, t := range tickets {
		if live[t.PostLote] {
			out.PostsDoLote = append(out.PostsDoLote, waitingItem{Codigo: t.Code, ID: t.ID, Tipo: t.Kind, Resumo: t.Decided + " | " + t.Summary, Arquivos: t.Files, Pedido: t.CreatedAt.In(saoPaulo).Format("02/01 15:04")})
		}
	}
	return nil
}
