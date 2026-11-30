// Package campaign são as regras de campanha de novidades no WhatsApp. Aqui não há
// envio: nada neste pacote fala com a internet, e nenhuma rota o usa ainda. Quem for
// enviar só recebe um destinatário por Next, que aplica todas as travas e reserva a
// pessoa antes de devolver. Na dúvida (erro, dado que falta), ninguém é devolvido.
package campaign

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"opdeals/internal/consent"
)

const (
	// EnvMonthlyCap é o teto mensal em reais. Vazio, inválido ou zero: não envia.
	EnvMonthlyCap = "CAMPANHA_TETO_MENSAL_BRL"

	personGap   = 7 * 24 * time.Hour // uma campanha por pessoa nesse prazo
	talkGap     = 24 * time.Hour     // falou com a loja: fica de fora
	firstHour   = 9
	lastHour    = 21 // até 20:59
	batchSize   = 20
	batchWindow = 30 * time.Minute
	approvalTTL = 48 * time.Hour

	// Pausa automática.
	recentWindow  = 20
	maxFailures   = 3 // falhas nos últimos recentWindow envios com resultado
	maxUnanswered = 5 // reservas sem resultado do envio
	resultTimeout = 15 * time.Minute

	TemplateApproved = "APPROVED"
	QualityGreen     = "GREEN"
)

type State string

const (
	StateDraft    State = "rascunho"
	StateAsked    State = "esperando_aprovacao"
	StateApproved State = "aprovada"
	StatePaused   State = "pausada"
	StateDone     State = "encerrada"
)

type SendStatus string

const (
	SendClaimed   SendStatus = "reservado" // devolvido por Next; não volta, mesmo sem resultado
	SendSent      SendStatus = "enviado"
	SendDelivered SendStatus = "entregue"
	SendRead      SendStatus = "lido"
	SendFailed    SendStatus = "falhou"
)

var (
	ErrNotFound    = errors.New("campanha não encontrada")
	ErrInvalid     = errors.New("campanha inválida")
	ErrState       = errors.New("a campanha não está nesse ponto")
	ErrApproval    = errors.New("aprovação inválida ou vencida: peça de novo")
	ErrNotReserved = errors.New("envio não reservado")
)

// Preview é exatamente o que o Jairo aprova. Qualquer mudança pede aprovação nova.
type Preview struct {
	Template string `json:"modelo"`
	Language string `json:"idioma"`
	Text     string `json:"texto"`
	// ImageURL e ImageSHA256 vão juntos: trocar o arquivo no mesmo endereço também
	// muda a prévia.
	ImageURL    string `json:"imagem,omitempty"`
	ImageSHA256 string `json:"imagemSHA256,omitempty"`
	Max         int    `json:"quantidadeMaxima"`
	UnitCents   int64  `json:"custoUnitarioCentavos"`
}

// CostCents é o custo estimado no máximo de envios.
func (p Preview) CostCents() int64 { return int64(p.Max) * p.UnitCents }

func (p Preview) hash() string {
	body, _ := json.Marshal(struct {
		Preview
		Cost int64
	}{p, p.CostCents()})
	sum := sha256.Sum256(body)
	return hex.EncodeToString(sum[:])
}

func (p Preview) validate() error {
	switch {
	case strings.TrimSpace(p.Template) == "" || strings.TrimSpace(p.Language) == "" || strings.TrimSpace(p.Text) == "":
		return fmt.Errorf("%w: falta modelo, idioma ou texto", ErrInvalid)
	case p.Max < 1 || p.Max > 5000:
		return fmt.Errorf("%w: quantidade máxima de 1 a 5000", ErrInvalid)
	case p.UnitCents < 1:
		return fmt.Errorf("%w: falta o custo por mensagem", ErrInvalid)
	case (p.ImageURL == "") != (p.ImageSHA256 == ""):
		return fmt.Errorf("%w: imagem precisa do endereço e da impressão digital", ErrInvalid)
	}
	return nil
}

type Send struct {
	Key       string     `json:"chave"`
	At        time.Time  `json:"em"`
	MessageID string     `json:"mensagem,omitempty"`
	Status    SendStatus `json:"situacao"`
	Replied   bool       `json:"respondeu,omitempty"`
	Left      bool       `json:"saiu,omitempty"`
	CostCents int64      `json:"custoCentavos"`
}

type Campaign struct {
	ID        string    `json:"id"`
	Preview   Preview   `json:"previa"`
	State     State     `json:"situacao"`
	Why       string    `json:"motivo,omitempty"`
	CreatedAt time.Time `json:"criadaEm"`
	// Aprovação: só o resumo do código, do pedido e da prévia aprovada ficam gravados.
	TokenHash    string    `json:"codigo,omitempty"`
	AskedHash    string    `json:"previaPedida,omitempty"`
	AskedAt      time.Time `json:"pedidaEm,omitzero"`
	ApprovedHash string    `json:"previaAprovada,omitempty"`
	ApprovedAt   time.Time `json:"aprovadaEm,omitzero"`
	Sends        []Send    `json:"envios,omitempty"`
}

// Facts é o que só o canal sabe. Um erro tira a pessoa (ou para a rodada).
type Facts interface {
	// Human diz se a conversa está com o Jairo.
	Human(phone string) (bool, error)
	// LastTalk é a última mensagem trocada, dos dois lados; zero se nunca.
	LastTalk(phone string) (time.Time, error)
	// TemplateStatus é a situação do modelo na Meta, e Quality a do número.
	TemplateStatus(name, language string) (string, error)
	Quality() (string, error)
}

type Consents interface {
	Accepted() ([]consent.Contact, error)
	Leave(phone, source string, at time.Time) error
}

type Store struct {
	path     string
	mu       sync.Mutex
	consents Consents
	zone     *time.Location
}

func NewStore(path string, c Consents, zone *time.Location) *Store {
	return &Store{path: path, consents: c, zone: zone}
}

func (s *Store) load() ([]Campaign, error) {
	body, err := os.ReadFile(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var out []Campaign
	if err := json.Unmarshal(body, &out); err != nil {
		return nil, err
	}
	return out, nil
}

func (s *Store) persist(all []Campaign) error {
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	body, err := json.MarshalIndent(all, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, body, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

func (s *Store) update(id string, fn func(all []Campaign, c *Campaign) error) (Campaign, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return Campaign{}, err
	}
	for i := range all {
		if all[i].ID != id {
			continue
		}
		if err := fn(all, &all[i]); err != nil {
			return Campaign{}, err
		}
		return all[i], s.persist(all)
	}
	return Campaign{}, ErrNotFound
}

func randomHex() (string, error) {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

func hashOf(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

func (s *Store) Create(p Preview, now time.Time) (Campaign, error) {
	if err := p.validate(); err != nil {
		return Campaign{}, err
	}
	id, err := randomHex()
	if err != nil {
		return Campaign{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return Campaign{}, err
	}
	c := Campaign{ID: id, Preview: p, State: StateDraft, CreatedAt: now}
	return c, s.persist(append(all, c))
}

// Edit troca a prévia e derruba a aprovação. Depois do primeiro envio não muda mais.
func (s *Store) Edit(id string, p Preview) (Campaign, error) {
	if err := p.validate(); err != nil {
		return Campaign{}, err
	}
	return s.update(id, func(_ []Campaign, c *Campaign) error {
		if len(c.Sends) > 0 || c.State == StateDone {
			return ErrState
		}
		c.Preview, c.State, c.Why = p, StateDraft, ""
		c.clearApproval()
		return nil
	})
}

func (c *Campaign) clearApproval() {
	c.TokenHash, c.AskedHash, c.ApprovedHash = "", "", ""
	c.AskedAt, c.ApprovedAt = time.Time{}, time.Time{}
}

// Ask pede a aprovação e devolve o código. Quem chama manda o código só para o
// celular do Jairo, com a prévia; ele não fica gravado.
func (s *Store) Ask(id string, now time.Time) (string, Campaign, error) {
	token, err := randomHex()
	if err != nil {
		return "", Campaign{}, err
	}
	c, err := s.update(id, func(_ []Campaign, c *Campaign) error {
		if c.State == StateDone || c.State == StateApproved {
			return ErrState
		}
		c.clearApproval()
		c.State, c.TokenHash, c.AskedHash, c.AskedAt = StateAsked, hashOf(token), c.Preview.hash(), now
		return nil
	})
	if err != nil {
		return "", Campaign{}, err
	}
	return token, c, nil
}

// Approve vale uma vez, no prazo, para a prévia que foi pedida.
func (s *Store) Approve(id, token string, now time.Time) (Campaign, error) {
	return s.update(id, func(_ []Campaign, c *Campaign) error {
		if c.State != StateAsked || c.TokenHash == "" || now.Sub(c.AskedAt) > approvalTTL ||
			subtle.ConstantTimeCompare([]byte(hashOf(token)), []byte(c.TokenHash)) != 1 || c.AskedHash != c.Preview.hash() {
			return ErrApproval
		}
		c.State, c.ApprovedHash, c.ApprovedAt, c.TokenHash, c.Why = StateApproved, c.AskedHash, now, "", ""
		return nil
	})
}

// Pause para a campanha. Voltar exige pedir a aprovação de novo.
func (s *Store) Pause(id, why string) (Campaign, error) {
	return s.update(id, func(_ []Campaign, c *Campaign) error {
		if c.State == StateDone {
			return ErrState
		}
		c.pause(why)
		return nil
	})
}

func (c *Campaign) pause(why string) {
	c.State, c.Why = StatePaused, why
	c.clearApproval()
}

// MonthlyCapCents lê o teto; zero quer dizer não enviar.
func MonthlyCapCents(getenv func(string) string) int64 {
	v, err := strconv.ParseFloat(strings.TrimSpace(strings.ReplaceAll(getenv(EnvMonthlyCap), ",", ".")), 64)
	if err != nil || math.IsNaN(v) || math.IsInf(v, 0) || v <= 0 || v > 100000 {
		return 0
	}
	return int64(math.Round(v * 100))
}

// Recipient é uma pessoa liberada para um envio.
type Recipient struct {
	Key   string
	Phone string
}

// Next reserva a próxima pessoa, ou diz por que não. A reserva é gravada antes de
// devolver e nunca é desfeita: repetir a rodada, ou cair no meio, não manda duas vezes.
func (s *Store) Next(id string, f Facts, capCents int64, now time.Time) (*Recipient, string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return nil, "", err
	}
	var c *Campaign
	for i := range all {
		if all[i].ID == id {
			c = &all[i]
		}
	}
	if c == nil {
		return nil, "", ErrNotFound
	}
	if c.State != StateApproved || c.ApprovedHash == "" || c.ApprovedHash != c.Preview.hash() {
		return nil, "sem aprovação do Jairo para esta prévia", nil
	}
	if h := now.In(s.zone).Hour(); h < firstHour || h >= lastHour {
		return nil, "fora do horário (9h às 21h)", nil
	}
	if why, err := channelProblem(f, c.Preview); err != nil {
		return nil, "não deu para conferir o modelo e o número na Meta", nil
	} else if why != "" {
		c.pause(why)
		return nil, why, s.persist(all)
	}
	if why := c.failing(now); why != "" {
		c.pause(why)
		return nil, why, s.persist(all)
	}
	if len(c.Sends) >= c.Preview.Max {
		c.State, c.Why = StateDone, "chegou na quantidade aprovada"
		return nil, c.Why, s.persist(all)
	}
	if capCents <= 0 {
		return nil, "sem teto mensal definido", nil
	}
	if spentInMonth(all, now, s.zone)+c.Preview.UnitCents > capCents {
		return nil, "teto do mês atingido", nil
	}
	if sentSince(all, now.Add(-batchWindow)) >= batchSize {
		return nil, "lote cheio, espere", nil
	}
	accepted, err := s.consents.Accepted()
	if err != nil {
		return nil, "", err
	}
	recent := recentlyMessaged(all, now)
	for _, p := range accepted {
		if recent[p.Key] || c.has(p.Key) {
			continue
		}
		human, err := f.Human(p.Phone)
		if err != nil || human {
			continue
		}
		last, err := f.LastTalk(p.Phone)
		if err != nil || (!last.IsZero() && now.Sub(last) < talkGap) {
			continue
		}
		c.Sends = append(c.Sends, Send{Key: p.Key, At: now, Status: SendClaimed, CostCents: c.Preview.UnitCents})
		if err := s.persist(all); err != nil {
			return nil, "", err
		}
		return &Recipient{Key: p.Key, Phone: p.Phone}, "", nil
	}
	return nil, "ninguém para enviar agora", nil
}

func channelProblem(f Facts, p Preview) (string, error) {
	st, err := f.TemplateStatus(p.Template, p.Language)
	if err != nil {
		return "", err
	}
	if st != TemplateApproved {
		return "o modelo não está aprovado na Meta", nil
	}
	q, err := f.Quality()
	if err != nil {
		return "", err
	}
	if q != QualityGreen {
		return "a qualidade do número na Meta não está verde", nil
	}
	return "", nil
}

func (c *Campaign) has(key string) bool {
	for _, x := range c.Sends {
		if x.Key == key {
			return true
		}
	}
	return false
}

// failing diz se a campanha deve parar: falhas demais, ou reservas sem resultado
// (o envio pode estar saindo sem ninguém conferir). Só conta o que veio depois da
// última aprovação: quem aprova de novo já viu o que fez parar.
func (c *Campaign) failing(now time.Time) string {
	unanswered, failed, seen := 0, 0, 0
	for i := len(c.Sends) - 1; i >= 0; i-- {
		x := c.Sends[i]
		if x.At.Before(c.ApprovedAt) {
			break
		}
		if x.Status == SendClaimed {
			if now.Sub(x.At) > resultTimeout {
				unanswered++
			}
			continue
		}
		if seen < recentWindow {
			seen++
			if x.Status == SendFailed {
				failed++
			}
		}
	}
	switch {
	case failed >= maxFailures:
		return "falhas demais nos últimos envios"
	case unanswered >= maxUnanswered:
		return "envios sem resultado"
	}
	return ""
}

func spentInMonth(all []Campaign, now time.Time, zone *time.Location) int64 {
	y, m, _ := now.In(zone).Date()
	var sum int64
	for _, c := range all {
		for _, x := range c.Sends {
			if sy, sm, _ := x.At.In(zone).Date(); sy == y && sm == m {
				sum += x.CostCents // reserva e falha também contam: na dúvida, foi cobrado
			}
		}
	}
	return sum
}

func sentSince(all []Campaign, from time.Time) int {
	n := 0
	for _, c := range all {
		for _, x := range c.Sends {
			if x.At.After(from) {
				n++
			}
		}
	}
	return n
}

func recentlyMessaged(all []Campaign, now time.Time) map[string]bool {
	out := map[string]bool{}
	for _, c := range all {
		for _, x := range c.Sends {
			if now.Sub(x.At) < personGap {
				out[x.Key] = true
			}
		}
	}
	return out
}

var rank = map[SendStatus]int{SendClaimed: 0, SendSent: 1, SendFailed: 2, SendDelivered: 2, SendRead: 3}

// Result guarda o resultado de um envio reservado. Aviso atrasado ou repetido não
// volta a situação. blocked é quando o canal diz que a pessoa bloqueou: para a campanha.
func (s *Store) Result(id, key string, st SendStatus, messageID string, blocked bool, now time.Time) (Campaign, error) {
	return s.update(id, func(_ []Campaign, c *Campaign) error {
		for i := range c.Sends {
			x := &c.Sends[i]
			if x.Key != key {
				continue
			}
			if rank[st] > rank[x.Status] {
				x.Status = st
			}
			if messageID != "" {
				x.MessageID = messageID
			}
			if c.State == StateApproved {
				if blocked {
					c.pause("cliente bloqueou a loja")
				} else if why := c.failing(now); why != "" {
					c.pause(why)
				}
			}
			return nil
		}
		return ErrNotReserved
	})
}

// Inbound trata a mensagem de um cliente: pedido de saída é gravado na hora; resposta
// entra no relatório. Devolve se foi saída.
func (s *Store) Inbound(phone, text string, now time.Time) (bool, error) {
	key, err := consent.Key(phone)
	if err != nil {
		return false, err
	}
	left := IsLeave(text)
	if left {
		// Primeiro a saída: se o resto falhar, a pessoa já está fora.
		if err := s.consents.Leave(phone, consent.SourceChat, now); err != nil {
			return true, err
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return left, err
	}
	for i := len(all) - 1; i >= 0; i-- {
		for j := range all[i].Sends {
			x := &all[i].Sends[j]
			if x.Key == key && now.Sub(x.At) < personGap && now.After(x.At) {
				x.Replied, x.Left = x.Replied || !left, x.Left || left
				return left, s.persist(all)
			}
		}
	}
	return left, nil
}

type Report struct {
	State     State  `json:"situacao"`
	Why       string `json:"motivo,omitempty"`
	Reserved  int    `json:"semResultado"`
	Sent      int    `json:"enviados"`
	Delivered int    `json:"entregues"`
	Read      int    `json:"lidos"`
	Failed    int    `json:"falhas"`
	Replies   int    `json:"respostas"`
	Left      int    `json:"saidas"`
	Sales     int    `json:"vendas"`
	SalesBRL  int64  `json:"vendasCentavos"`
	CostCents int64  `json:"custoEstimadoCentavos"`
}

// Sale é uma compra paga: venda até 7 dias depois do envio conta para a campanha.
// Mostra quem recebeu e comprou; não prova que comprou por causa da mensagem.
type Sale struct {
	Phone string
	At    time.Time
	Cents int64
}

func (s *Store) Report(id string, sales []Sale) (Report, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return Report{}, err
	}
	for _, c := range all {
		if c.ID != id {
			continue
		}
		r := Report{State: c.State, Why: c.Why}
		at := map[string]time.Time{}
		for _, x := range c.Sends {
			r.CostCents += x.CostCents
			switch x.Status {
			case SendClaimed:
				r.Reserved++
			case SendFailed:
				r.Failed++
			case SendRead:
				r.Read++
				fallthrough
			case SendDelivered:
				r.Delivered++
				fallthrough
			case SendSent:
				r.Sent++
				at[x.Key] = x.At
			}
			if x.Replied {
				r.Replies++
			}
			if x.Left {
				r.Left++
			}
		}
		for _, v := range sales {
			key, err := consent.Key(v.Phone)
			if err != nil {
				continue
			}
			if sent, ok := at[key]; ok && v.At.After(sent) && v.At.Sub(sent) < personGap {
				r.Sales++
				r.SalesBRL += v.Cents
			}
		}
		return r, nil
	}
	return Report{}, ErrNotFound
}
