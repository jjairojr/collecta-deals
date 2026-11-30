package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Lote de posts contínuo (pedido do CEO, 30/11/2026, sobre a fala do Jairo: "eu não
// consigo ficar parando"). Uma frase do Jairo vale até ele mandar parar, com teto por
// semana. O resto é o lote semanal: mesmos formatos, canais, 1 hora de antecedência,
// parar_lote_posts e rejeitar_post_do_lote.
//
// Como a frase vale por muito tempo, ela não vale só por estar gravada: a cada post a
// mensagem é achada de novo no banco do OpenBot, com o mesmo texto e escrita pelo
// Jairo, e o que ele escreveu depois é lido. Mandou parar, negou ou escreveu frase
// nova: não sai sem código. Se não dá para ler o chat, também não.

const (
	contLoteFile = "lote-posts-continuo.json"
	// contHorizon limita o que um post aprovado pode esperar na fila: parar não tira
	// da fila o que já foi aprovado.
	contHorizon = 7 * 24 * time.Hour

	contLoteShape = `"Aprovo os posts até eu mandar parar: até N posts por semana. Formatos: post, carrossel, reels. Canais: Instagram e TikTok."`
)

var (
	contLoteHead = regexp.MustCompile(`(?i)^\s*aprovo os posts at[ée] eu mandar parar\s*:\s*at[ée] (\d{1,3}) posts? por semana\b`)
	contAny      = regexp.MustCompile(`(?i)aprovo os posts at[ée] eu mandar parar`)
	// Assunto: qualquer fala dele sobre post, postagem, publicação, lote ou fila.
	contTopic = regexp.MustCompile(`(?i)\blotes?\b|\bpost(s|a|e|ar|em|ou|ando|agem|agens)?\b|\bpubli(ca|que|car|quem|cando|cação|cações)\b|\bfila\b|\binstagram\b|\btiktok\b|\btudo\b`)
	// Parada. "para" é quase sempre preposição: conta como ordem no começo da frase,
	// depois de "pode", "manda", "quero"..., ou em "para de".
	contStop = regexp.MustCompile(`(?i)(?:^|[.!?,;:]\s*|\b(?:pode|manda|mandei|quero|favor)\s+)par(?:a|e|em|ar)\b|\bpar[ae] de\b|\bparem? (?:com|o|os|tudo)\b|\bchega de\b|\bsuspend|\bencerr|\bdeslig|\bpaus(?:a|e|ar|em)\b|\bn[ãa]o (?:autoriz|quero (?:mais )?(?:post|public|que post|que public))|\bsem (?:post|publica)|\btir(?:a|e|ar) (?:o|os) (?:lote|posts?)\b`)
	// Ordem curta, sem dizer de quê: com o lote valendo, é dele.
	contBare = regexp.MustCompile(`(?i)^\s*(?:pode |manda |é pra )?par(?:a|e|ar)\b\W*(?:j[áa]|agora|tudo|isso|com isso|por favor)?\W*$`)
)

type contLote struct {
	MessageID string    `json:"mensagem"`
	MessageAt string    `json:"mensagem_em"`
	Phrase    string    `json:"frase"`
	Max       int       `json:"teto_por_semana"`
	Formats   []string  `json:"formatos"`
	Channels  []string  `json:"canais"`
	SavedAt   time.Time `json:"gravado_em"`
	StoppedAt time.Time `json:"parado_em,omitzero"`
	StopWhy   string    `json:"parado_por,omitempty"`
}

func parseContLote(text string) (contLote, error) {
	m := contLoteHead.FindStringSubmatch(text)
	switch {
	case m == nil:
		return contLote{}, errors.New("a frase não segue o formato " + contLoteShape)
	case len(contAny.FindAllString(text, -1)) > 1 || strings.Contains(strings.ToLower(text), "aprovo os posts da semana"):
		return contLote{}, errors.New("a frase tem mais de um lote: um por frase")
	case negativeWords.MatchString(text):
		return contLote{}, errors.New("a frase tem negação (não, rejeito, cancela...): não vale como aprovação")
	case postLoteUntil.MatchString(text):
		return contLote{}, errors.New("a frase contínua não leva prazo: para uma semana, use " + postLoteShape)
	}
	if rest := contLoteHead.ReplaceAllString(text, ""); contStop.MatchString(strings.TrimSpace(rest)) {
		return contLote{}, errors.New("a frase também manda parar: não vale como aprovação")
	}
	n, _ := strconv.Atoi(m[1])
	if n < 1 || n > postLoteMax {
		return contLote{}, fmt.Errorf("o teto por semana vai de 1 a %d posts", postLoteMax)
	}
	formats, channels, err := postLoteLists(text)
	if err != nil {
		return contLote{}, err
	}
	return contLote{Max: n, Formats: formats, Channels: channels}, nil
}

func mondayOf(when time.Time) time.Time {
	d := when.In(saoPaulo)
	d = time.Date(d.Year(), d.Month(), d.Day(), 0, 0, 0, 0, saoPaulo)
	return d.AddDate(0, 0, -(int(d.Weekday())+6)%7)
}

// week é o lote da semana do post. O id é a segunda-feira, o mesmo do lote semanal: as
// vagas das duas formas somam na mesma semana.
func (c contLote) week(when time.Time) postLote {
	from := mondayOf(when)
	return postLote{ID: from.Format("2006-01-02"), From: from.Format("2006-01-02"), To: from.AddDate(0, 0, 6).Format("2006-01-02"),
		Until: from.AddDate(0, 0, 7).Add(-time.Minute), Max: c.Max, Formats: c.Formats, Channels: c.Channels, MessageID: c.MessageID,
		Phrase: c.Phrase, SavedAt: c.SavedAt, StoppedAt: c.StoppedAt, StopWhy: c.StopWhy, Continuous: true}
}

func (a *app) loadContLote() (*contLote, error) {
	data, err := os.ReadFile(filepath.Join(a.cfg.DataDir, contLoteFile))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var c contLote
	if err := json.Unmarshal(data, &c); err != nil {
		return nil, fmt.Errorf("%s: %v", contLoteFile, err)
	}
	return &c, nil
}

func (a *app) saveContLote(c contLote) error {
	data, err := json.MarshalIndent(c, "", "  ")
	if err != nil {
		return err
	}
	tmp := filepath.Join(a.cfg.DataDir, contLoteFile+".tmp")
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(a.cfg.DataDir, contLoteFile))
}

// stopsCont diz se a mensagem do Jairo derruba o lote contínuo: ordem de parar, ou
// negação sobre posts. Negação com o código de um post é sobre aquele post. Na dúvida
// derruba: reabrir custa uma frase.
func stopsCont(text string, known map[string]bool) bool {
	if contLoteHead.MatchString(text) {
		return false
	}
	if contBare.MatchString(text) || (contTopic.MatchString(text) && contStop.MatchString(text)) {
		return true
	}
	return contTopic.MatchString(text) && negativeWords.MatchString(text) && len(codesIn(text, known)) == 0
}

// contRefusal confere o lote contínuo na hora do post ("" = vale). Se o Jairo mandou
// parar, grava a parada. Chamar com a trava do lote.
func (a *app) contRefusal(ctx context.Context, c *contLote, when time.Time) (string, error) {
	if !c.StoppedAt.IsZero() {
		return "o lote contínuo foi parado", nil
	}
	if when.Sub(a.now()) > contHorizon {
		return "o lote contínuo aprova só o que sai nos próximos 7 dias", nil
	}
	chats, on := a.chatApprovers()
	if !on {
		return "a aprovação pelo chat está desligada", nil
	}
	at, err := time.Parse(time.RFC3339Nano, c.MessageAt)
	if err != nil {
		return "o registro do lote contínuo está sem a hora da frase", nil
	}
	msgs, err := a.readChat(ctx, chats, at)
	if err != nil {
		return "não consegui ler o chat do OpenBot para conferir o lote contínuo", nil
	}
	tickets, err := a.loadTickets()
	if err != nil {
		return "", err
	}
	known := make(map[string]bool, len(tickets))
	for _, t := range tickets {
		known[t.Code] = true
	}
	var phrase *chatMsg
	for i := range msgs {
		if msgs[i].ID == c.MessageID {
			phrase = &msgs[i]
		}
	}
	if phrase == nil || !phrase.human() || phrase.Text != c.Phrase || phrase.At != c.MessageAt {
		return "não achei no chat a frase do Jairo que abriu o lote contínuo, igual à gravada", nil
	}
	if got, err := parseContLote(phrase.Text); err != nil || got.Max != c.Max ||
		strings.Join(got.Formats, "+") != strings.Join(c.Formats, "+") || strings.Join(got.Channels, "+") != strings.Join(c.Channels, "+") {
		return "o lote contínuo gravado não bate com a frase do Jairo", nil
	}
	for _, m := range msgs {
		if !m.human() || m.ID == c.MessageID || m.At < c.MessageAt {
			continue
		}
		if contLoteHead.MatchString(m.Text) {
			return "o Jairo escreveu uma frase contínua mais nova: grave com aprovar_lote_posts", nil
		}
		if stopsCont(m.Text, known) {
			c.StoppedAt, c.StopWhy = a.now(), fmt.Sprintf("o Jairo escreveu no chat: %q", cleanLine(m.Text))
			if err := a.saveContLote(*c); err != nil {
				return "", err
			}
			a.logLine("lote de posts contínuo parado: " + c.StopWhy)
			return "o Jairo mandou parar o lote contínuo", nil
		}
	}
	return "", nil
}

// recordCont confere e guarda a frase contínua. newer são as mensagens depois dela.
func (a *app) recordCont(ctx context.Context, pick chatMsg, newer []chatMsg, onlyCheck bool) (postLoteOutput, error) {
	c, err := parseContLote(pick.Text)
	if err != nil {
		return postLoteOutput{}, fmt.Errorf("%v. Frase: %q", err, pick.Text)
	}
	c.MessageID, c.MessageAt, c.Phrase, c.SavedAt = pick.ID, pick.At, pick.Text, a.now()
	tickets, err := a.loadTickets()
	if err != nil {
		return postLoteOutput{}, err
	}
	known := make(map[string]bool, len(tickets))
	for _, t := range tickets {
		known[t.Code] = true
	}
	for _, m := range newer {
		if m.human() && stopsCont(m.Text, known) {
			return postLoteOutput{}, fmt.Errorf("depois dessa frase o Jairo escreveu outra sobre o lote, e vale a última. Frase: %q", m.Text)
		}
	}
	if !onlyCheck {
		err := a.withPostLoteLock(func() error {
			old, err := a.loadContLote()
			if err != nil {
				return err
			}
			if old != nil && !old.StoppedAt.IsZero() && (old.MessageID == c.MessageID || c.MessageAt <= old.StoppedAt.UTC().Format("2006-01-02T15:04:05.000Z")) {
				return errors.New("esse lote foi parado: só volta com uma frase nova do Jairo")
			}
			weeks, err := a.loadPostLotes()
			if err != nil {
				return err
			}
			for _, w := range weeks {
				if !w.StoppedAt.IsZero() && c.MessageAt <= w.StoppedAt.UTC().Format("2006-01-02T15:04:05.000Z") {
					return errors.New("o lote da semana foi parado depois dessa frase: só volta com uma frase nova do Jairo")
				}
			}
			return a.saveContLote(c)
		})
		if err != nil {
			return postLoteOutput{}, err
		}
		a.logLine(fmt.Sprintf("lote de posts contínuo gravado: até %d por semana, formatos %s, canais %s (mensagem %s)", c.Max,
			strings.Join(c.Formats, "+"), strings.Join(c.Channels, "+"), c.MessageID))
	}
	out, err := a.postLoteView(c.week(a.now()))
	if err != nil {
		return postLoteOutput{}, err
	}
	out.Gravado, out.Proximo = !onlyCheck, "frase conferida; o lote não foi gravado"
	if out.Gravado {
		out.Proximo = "lote contínuo gravado, até o Jairo mandar parar. Post que cabe na frase sai sem código; esperando_jairo mostra as vagas da semana. Para tirar um da fila, rejeitar_post_do_lote; para encerrar, parar_lote_posts."
	}
	return out, nil
}
