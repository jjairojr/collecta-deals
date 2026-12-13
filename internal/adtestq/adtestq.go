package adtestq

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

var (
	ErrNotFound     = errors.New("teste de anúncio não encontrado")
	ErrBadToken     = errors.New("código de aprovação inválido")
	ErrNotPending   = errors.New("teste já foi decidido")
	ErrWrongStatus  = errors.New("teste não está na situação certa para isso")
	ErrInvalidInput = errors.New("teste de anúncio inválido")
	ErrOverBudget   = errors.New("passa do teto de verba da semana")
	// ErrTooManyAds: o teste no ar já tem o máximo de anúncios ativos (ou esperando
	// subir), ou já recebeu o máximo de criativos.
	ErrTooManyAds = errors.New("o teste já tem 5 anúncios ativos ou esperando subir (ou 15 criativos no total): pause um antes")
	// ErrLastAd: pausar este anúncio deixaria o teste sem nenhum ativo.
	ErrLastAd = errors.New("é o último anúncio ativo do teste: pelo menos 1 fica no ar (para parar tudo, a regra de pausa de campanha continua valendo)")
	// ErrDuplicate: o mesmo arquivo ou post já está no teste.
	ErrDuplicate = errors.New("este criativo já está no teste")
	// ErrTooManyAdsConsolidated: o mesmo, com os limites da campanha consolidada.
	// ErrDuplicateWeek: já há uma verba da consolidada esperando aprovação ou subida
	// para a mesma semana.
	ErrDuplicateWeek          = errors.New("já há uma verba da campanha consolidada pendente ou aprovada para essa semana")
	ErrTooManyAdsConsolidated = errors.New("a campanha consolidada já tem 20 anúncios ativos ou esperando subir (ou 40 criativos no total): pause um antes")
)

const (
	StatusPending  = "pending"
	StatusApproved = "approved"
	StatusRejected = "rejected"
	StatusRunning  = "running"
	StatusDone     = "done"
	StatusFailed   = "failed"
)

const (
	WeeklyCapCents = 90000 // vendas, seguidores e remarketing (Jairo, 27/11: dezembro até R$ 900/semana; CEO, 07/12: igual ao plano e ao ads_projetos)
	// Mensagens (compra de cartas, clique para WhatsApp) has its own budget,
	// outside the sales one (Jairo, 27/11: "até R$ 1.000/mês"): R$ 250 a week
	// (rolling 7 days) and R$ 1.000 a calendar month in Goiânia.
	MessagesWeeklyCapCents  = 25000
	MessagesMonthlyCapCents = 100000
	// Teste fora do consolidado: até R$ 450 (CEO Collecta, 13/12/2026, para o teste do
	// Lote A de R$ 150/dia por 3 dias; Jairo: "o conjunto de anuncios deve gastar 150
	// por dia, vamos testar 3 dias"). O teto da semana continua R$ 900.
	MaxBudgetCents = 45000
	// Campanha consolidada (Jairo, 10/12/2026: "Pode fazer a 1 e a 2 ai"; CEO e
	// Coordenação Tráfego no mesmo dia): 1 campanha e 1 conjunto de vendas que
	// continuam de semana em semana. Cada semana é um teste consolidado com a sua
	// verba aprovada, até o teto da semana; os criativos se somam até 20 ativos.
	MaxConsolidatedBudgetCents = WeeklyCapCents
	MaxConsolidatedActive      = 20
	MaxConsolidatedTotal       = 40
	BudgetWindow               = 7 * 24 * time.Hour
	MinBudgetCents             = 3000
	MinDays                    = 3
	MaxDays                    = 7
	MinCreatives               = 2
	MaxCreatives               = 5
	// MaxTotalCreatives é quantos criativos um teste pode receber somando os que
	// entram com ele no ar (troca diária: até 2 por dia num teste de 7 dias).
	MaxTotalCreatives = 15
	reviewMax         = 300
	pauseReasonMax    = 300
	// O corte automático não pausa anúncio que gastou menos que o piso do teste
	// (Jairo, 10/12/2026: "nenhum criativo é cortado antes de cerca de R$ 50 gastos
	// sem checkout"). Cada teste pode trazer o seu piso, dentro da faixa; sem ele,
	// vale o padrão, inclusive nos testes que já estavam no ar.
	DefaultCutFloorCents = 5000
	MinCutFloorCents     = 1500
	MaxCutFloorCents     = 15000
)

var (
	objectives = map[string]bool{"seguidores": true, "vendas": true, "mensagens": true}
	audiences  = map[string]bool{"goiania": true, "brasil": true, "remarketing": true, "semelhante": true, "clientes": true, "aberto": true}
	kinds      = map[string]bool{"video": true, "imagem": true, "post": true}
)

// SalesEvents are the site events a vendas test can optimize for.
var SalesEvents = map[string]bool{"compra": true, "checkout": true, "carrinho": true}

type Creative struct {
	Path     string `json:"path"`
	SHA256   string `json:"sha256"`
	Size     int64  `json:"size"`
	Kind     string `json:"kind"`
	Thumb    string `json:"thumb,omitempty"`
	Text     string `json:"text"`
	Headline string `json:"headline,omitempty"`
	Hook     string `json:"hook"`
	// Link is this creative's own page on the site (vendas only); empty = the
	// test's link. Lets one test send each ad to its own product.
	Link string `json:"link,omitempty"`
	// MediaID is the Instagram media boosted by a "post" creative (an existing
	// post, reel or carousel of the store's account); Permalink is its address.
	// For a post, Path is only the preview image and Text the caption excerpt.
	MediaID   string `json:"mediaId,omitempty"`
	Permalink string `json:"permalink,omitempty"`
	// Review é o registro da Revisão (o parecer que aprovou este criativo) de um
	// criativo posto num teste que já está no ar; AddedAt, quando entrou. Os
	// criativos que sobem com o teste não têm nenhum dos dois.
	Review  string    `json:"review,omitempty"`
	AddedAt time.Time `json:"addedAt,omitzero"`
	// CarriedFrom: anúncio que veio ativo do teste consolidado anterior (o mesmo
	// anúncio no Meta, com o aprendizado dele).
	CarriedFrom string `json:"carriedFrom,omitempty"`
}

// PauseAsk é o pedido do Tráfego para pausar um anúncio (pelo índice do criativo)
// de um teste no ar; a rodada dos anúncios pausa no Meta e o pedido some.
type PauseAsk struct {
	Creative int       `json:"creative"`
	Reason   string    `json:"reason"`
	At       time.Time `json:"at"`
}

type MetaAd struct {
	ID       string `json:"id"`
	Creative int    `json:"creative"`
	Paused   bool   `json:"paused,omitempty"`
	Reason   string `json:"reason,omitempty"`
	// Spend and Results are this ad's numbers at the last review, measured in Meta.Metric.
	Spend   float64 `json:"spend,omitempty"`
	Results float64 `json:"results,omitempty"`
	// Judged is what the automatic cut counted at the last review, in Meta.CutMetric
	// (in a checkout test, checkouts, even while Metric falls back to page views).
	Judged float64 `json:"judged,omitempty"`
}

// Refused is a creative Meta would not run (for a post: licensed music, a
// filter, a deleted post); the test went live without it.
type Refused struct {
	Creative int    `json:"creative"`
	Reason   string `json:"reason"`
}

type Meta struct {
	CampaignID string   `json:"campaignId"`
	AdSetID    string   `json:"adSetId"`
	Ads        []MetaAd `json:"ads"`
	Metric     string   `json:"metric,omitempty"`
	CutMetric  string   `json:"cutMetric,omitempty"`
	// Só na campanha consolidada: o teste que este continua (mesma campanha e
	// conjunto) e quanto o conjunto já tinha gastado quando ele começou. O gasto
	// deste teste é o do conjunto menos BaseSpentCents.
	ContinuesFrom  string    `json:"continuesFrom,omitempty"`
	BaseSpentCents int64     `json:"baseSpentCents,omitempty"`
	Refused        []Refused `json:"refused,omitempty"`
}

type Test struct {
	ID        string `json:"id"`
	Objective string `json:"objective"`
	Audience  string `json:"audience"`
	Link      string `json:"link,omitempty"`
	// Event is what a vendas test optimizes for: compra (default), checkout or carrinho.
	Event       string     `json:"event,omitempty"`
	Creatives   []Creative `json:"creatives"`
	BudgetCents int64      `json:"budgetCents"`
	Days        int        `json:"days"`
	// CutFloorCents é o piso do corte automático deste teste: nenhum anúncio é
	// pausado pelo desempenho antes de gastar isso. Zero = DefaultCutFloorCents.
	CutFloorCents int64 `json:"cutFloorCents,omitempty"`
	// NoAdCut desliga o corte automático por anúncio: o Meta distribui a verba
	// dentro do conjunto (Coordenação Tráfego, 10/12/2026: "cortar no nível do
	// conjunto"). Pausa manual do Tráfego continua valendo; parar o conjunto
	// inteiro continua sendo decisão do CEO.
	NoAdCut bool `json:"noAdCut,omitempty"`
	// Consolidated marca a verba de uma semana da campanha consolidada de vendas;
	// Week é a segunda-feira (AAAA-MM-DD, São Paulo) da semana que ela paga. O teste
	// vai até o fim dessa semana e, se houver um consolidado no ar, continua o
	// mesmo conjunto em vez de criar campanha nova.
	Consolidated bool   `json:"consolidated,omitempty"`
	Week         string `json:"week,omitempty"`
	Note         string `json:"note,omitempty"`
	Status       string `json:"status"`
	Token        string `json:"token,omitempty"`
	Error        string `json:"error,omitempty"`
	Meta         *Meta  `json:"meta,omitempty"`
	Summary      string `json:"summary,omitempty"`
	// SpentCents é o gasto real no Meta, gravado ao terminar. Teste terminado
	// conta no teto pelo que gastou, não pela verba aprovada.
	SpentCents *int64 `json:"spentCents,omitempty"`
	// PauseAsks são os anúncios que o Tráfego pediu para pausar e a rodada ainda
	// não pausou.
	PauseAsks  []PauseAsk `json:"pauseAsks,omitempty"`
	CreatedAt  time.Time  `json:"createdAt"`
	DecidedAt  time.Time  `json:"decidedAt,omitzero"`
	StartedAt  time.Time  `json:"startedAt,omitzero"`
	EndsAt     time.Time  `json:"endsAt,omitzero"`
	FinishedAt time.Time  `json:"finishedAt,omitzero"`
}

func (t Test) Public() Test {
	t.Token = ""
	return t
}

func Valid(t Test) bool {
	if !objectives[t.Objective] || !audiences[t.Audience] || t.BudgetCents < MinBudgetCents {
		return false
	}
	if t.Consolidated {
		// Uma semana da campanha consolidada: vendas, até o teto da semana, do
		// início até o fim da semana dela (1 a 7 dias), com 1 a 5 criativos novos
		// (os ativos da semana anterior continuam).
		if t.Objective != "vendas" || !ValidWeek(t.Week) || t.BudgetCents > MaxConsolidatedBudgetCents || t.Days < 1 || t.Days > MaxDays || len(t.Creatives) < 1 || len(t.Creatives) > MaxCreatives {
			return false
		}
	} else if t.Week != "" || t.BudgetCents > MaxBudgetCents || t.Days < MinDays || t.Days > MaxDays || len(t.Creatives) < MinCreatives || len(t.Creatives) > MaxCreatives {
		return false
	}
	if t.CutFloorCents != 0 && (t.CutFloorCents < MinCutFloorCents || t.CutFloorCents > MaxCutFloorCents) {
		return false
	}
	if t.Objective == "vendas" && t.Link == "" {
		return false
	}
	if t.Event != "" && (t.Objective != "vendas" || !SalesEvents[t.Event]) {
		return false
	}
	for _, c := range t.Creatives {
		if !validCreative(c) {
			return false
		}
	}
	return true
}

func validCreative(c Creative) bool {
	if c.Kind == "post" {
		return c.MediaID != ""
	}
	return kinds[c.Kind] && c.Path != "" && c.SHA256 != "" && c.Text != "" && (c.Kind != "video" || c.Thumb != "")
}

// WeekOf é a segunda-feira (AAAA-MM-DD) da semana de `now` em São Paulo.
func WeekOf(now time.Time) string {
	return weekStart(now).Format(time.DateOnly)
}

// WeekStart é o começo (segunda 00:00, São Paulo) da semana AAAA-MM-DD.
func WeekStart(week string) (time.Time, bool) {
	d, err := time.ParseInLocation(time.DateOnly, week, saoPaulo)
	if err != nil || d.Weekday() != time.Monday {
		return time.Time{}, false
	}
	return d, true
}

// WeekEnd é o fim da semana AAAA-MM-DD: a segunda seguinte, 00:00.
func WeekEnd(week string) time.Time {
	start, _ := WeekStart(week)
	return start.AddDate(0, 0, 7)
}

func ValidWeek(week string) bool {
	_, ok := WeekStart(week)
	return ok
}

// CutFloor é o piso do corte automático do teste, em centavos.
func CutFloor(t Test) int64 {
	if t.CutFloorCents == 0 {
		return DefaultCutFloorCents
	}
	return t.CutFloorCents
}

// inMeta diz se o criativo i já virou anúncio no Meta ou foi recusado por ele.
func inMeta(m *Meta, i int) bool {
	if m == nil {
		return false
	}
	for _, ad := range m.Ads {
		if ad.Creative == i {
			return true
		}
	}
	for _, r := range m.Refused {
		if r.Creative == i {
			return true
		}
	}
	return false
}

// Pending são os criativos postos com o teste no ar que ainda não viraram anúncio
// (nem foram recusados pelo Meta): a rodada dos anúncios sobe cada um.
func Pending(t Test) []int {
	var out []int
	for i, c := range t.Creatives {
		if !c.AddedAt.IsZero() && !inMeta(t.Meta, i) {
			out = append(out, i)
		}
	}
	return out
}

func asked(t Test, creative int) bool {
	for _, a := range t.PauseAsks {
		if a.Creative == creative {
			return true
		}
	}
	return false
}

// activeAds conta os anúncios no ar que ninguém pediu para pausar.
func activeAds(t Test) int {
	n := 0
	if t.Meta == nil {
		return 0
	}
	for _, ad := range t.Meta.Ads {
		if !ad.Paused && !asked(t, ad.Creative) {
			n++
		}
	}
	return n
}

func refused(t Test, i int) bool {
	if t.Meta == nil {
		return false
	}
	for _, r := range t.Meta.Refused {
		if r.Creative == i {
			return true
		}
	}
	return false
}

type Store struct {
	path string
	now  func() time.Time
	mu   sync.Mutex
}

func NewStore(path string) *Store {
	return &Store{path: path, now: time.Now}
}

func NewStoreWithClock(path string, now func() time.Time) *Store {
	return &Store{path: path, now: now}
}

func (s *Store) load() ([]Test, error) {
	body, err := os.ReadFile(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return []Test{}, nil
	}
	if err != nil {
		return nil, err
	}
	var out []Test
	if err := json.Unmarshal(body, &out); err != nil {
		return nil, err
	}
	return out, nil
}

func (s *Store) persist(all []Test) error {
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

// messagesPool reports whether an objective spends the separate buying budget.
func messagesPool(objective string) bool {
	return objective == "mensagens"
}

// committed sums what non-rejected tests created since `since` hold in the same
// pool as `objective` (mensagens alone; everything else together): the whole
// approved budget while a test can still spend, and the real spend once it is
// done (Jairo/CEO, 28/11/2026: tests closed early were holding budget they will
// never spend).
func committed(all []Test, since time.Time, objective string) int64 {
	var sum int64
	for _, t := range all {
		if t.Status != StatusRejected && !t.CreatedAt.Before(since) && messagesPool(t.Objective) == messagesPool(objective) {
			sum += Held(t)
		}
	}
	return sum
}

// spentInSummary reads the spend out of a summary: the executor's ("R$ 116.29
// gastos de ...") or one written by hand ("Gasto real segundo o Meta: R$ 75,06").
var spentInSummary = regexp.MustCompile(`(?i)(?:R\$\s*([\d.,]+)\s+gastos?\s+de|gasto\s+real[^R]{0,40}R\$\s*([\d.,]+))`)

func parseReais(s string) (int64, bool) {
	s = strings.TrimRight(s, ".,")
	if i := strings.LastIndexAny(s, ".,"); i >= 0 && len(s)-i == 3 {
		s = strings.NewReplacer(".", "", ",", "").Replace(s[:i]) + "." + s[i+1:]
	} else {
		s = strings.NewReplacer(".", "", ",", "").Replace(s)
	}
	v, err := strconv.ParseFloat(s, 64)
	if err != nil || v < 0 {
		return 0, false
	}
	return int64(math.Round(v * 100)), true
}

// Held is what a test holds of the budget: the whole budget until it is done;
// then the recorded spend, or the spend in its summary, or (without either) the
// whole budget, as before. Never more than the approved budget.
func Held(t Test) int64 {
	if t.Status != StatusDone {
		return t.BudgetCents
	}
	if t.SpentCents != nil {
		return min(max(*t.SpentCents, 0), t.BudgetCents)
	}
	if m := spentInSummary.FindStringSubmatch(t.Summary); m != nil {
		raw := m[1]
		if raw == "" {
			raw = m[2]
		}
		if v, ok := parseReais(raw); ok {
			return min(v, t.BudgetCents)
		}
	}
	return t.BudgetCents
}

var saoPaulo = func() *time.Location {
	loc, err := time.LoadLocation("America/Sao_Paulo")
	if err != nil {
		return time.FixedZone("BRT", -3*60*60)
	}
	return loc
}()

func monthStart(now time.Time) time.Time {
	local := now.In(saoPaulo)
	return time.Date(local.Year(), local.Month(), 1, 0, 0, 0, 0, saoPaulo)
}

// weekStart is the Monday 00:00 (São Paulo) of the week of `now`: the same
// Monday-to-Sunday week as the weekly batch (lote) the Jairo approves.
func weekStart(now time.Time) time.Time {
	local := now.In(saoPaulo)
	back := (int(local.Weekday()) + 6) % 7 // Monday = 0
	return time.Date(local.Year(), local.Month(), local.Day()-back, 0, 0, 0, 0, saoPaulo)
}

// salesWeek sums what sales and followers tests hold in the calendar week that
// starts at `week` (Monday 00:00, São Paulo), seen at `now`. A consolidated week
// counts only in its own week. Any other test spreads what it holds evenly over
// its days, each day in its own week (CEO Collecta, 13/12/2026: a 3-day test
// started on Sunday puts 1 day on this week and 2 on the next, instead of the
// whole budget on the week it starts). A test without known days or start keeps
// the old rule: the whole amount in a week where it was created, can still spend
// or finished (CEO, 07/12/2026: calendar week, not a rolling 7 days).
func salesWeek(all []Test, week, now time.Time) int64 {
	end := week.AddDate(0, 0, 7)
	var sum int64
	for _, t := range all {
		if t.Status == StatusRejected || messagesPool(t.Objective) {
			continue
		}
		if t.Consolidated {
			// A verba de uma semana da consolidada conta só na semana dela: o conjunto
			// continua na semana seguinte com outra verba aprovada, e o que já foi gasto
			// não entra de novo (Coordenação Tráfego, 10/12/2026).
			if t.Week == week.Format(time.DateOnly) {
				sum += Held(t)
			}
			continue
		}
		if (t.Status == StatusPending || t.Status == StatusApproved) && t.CreatedAt.Before(now.Add(-BudgetWindow)) && t.CreatedAt.Before(week) {
			continue // esperando há mais de 7 dias: não sobe mais
		}
		if from, days, ok := spendDays(t, now); ok {
			sum += inWeek(Held(t), from, days, week)
			continue
		}
		counts := !t.CreatedAt.Before(week) && t.CreatedAt.Before(end)
		switch t.Status {
		case StatusRunning:
			counts = true
		case StatusPending, StatusApproved:
			counts = true
		case StatusDone:
			counts = counts || !t.FinishedAt.IsZero() && !t.FinishedAt.Before(week) && t.FinishedAt.Before(end)
		}
		if counts {
			sum += Held(t)
		}
	}
	return sum
}

// spendDays é o primeiro dia (São Paulo) e quantos dias o teste gasta: no ar,
// desde que subiu, pelos dias dele; esperando ou aprovado, a partir de hoje (ou
// do dia em que foi criado, se for depois); terminado, de quando subiu até o dia
// em que terminou. ok=false quando não dá para saber.
func spendDays(t Test, now time.Time) (time.Time, int, bool) {
	switch t.Status {
	case StatusRunning:
		if t.StartedAt.IsZero() || t.Days < 1 {
			return time.Time{}, 0, false
		}
		return dayOf(t.StartedAt), t.Days, true
	case StatusPending, StatusApproved:
		if t.Days < 1 {
			return time.Time{}, 0, false
		}
		from := dayOf(now)
		if c := dayOf(t.CreatedAt); c.After(from) {
			from = c
		}
		return from, t.Days, true
	case StatusDone:
		last := t.FinishedAt
		if last.IsZero() {
			last = t.EndsAt
		}
		if t.StartedAt.IsZero() || last.IsZero() {
			return time.Time{}, 0, false
		}
		from := dayOf(t.StartedAt)
		days := 1
		for d := from.AddDate(0, 0, 1); !d.After(last); d = d.AddDate(0, 0, 1) {
			days++
		}
		return from, days, true
	}
	return time.Time{}, 0, false
}

// dayOf é o começo (00:00, São Paulo) do dia de `t`.
func dayOf(t time.Time) time.Time {
	local := t.In(saoPaulo)
	return time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, saoPaulo)
}

// WeekShare é a parte de uma verba que cai numa semana (Week é a segunda-feira
// AAAA-MM-DD).
type WeekShare struct {
	Week  string
	Cents int64
}

// WeekShares reparte `cents` em `days` dias iguais a partir do dia de `from`
// (São Paulo), cada dia na sua semana. Os centavos que sobram da divisão vão
// para os primeiros dias. Ex.: R$ 450 em 3 dias a partir de domingo 13/12 dá
// R$ 150 na semana de 07/12 e R$ 300 na de 14/12.
func WeekShares(cents int64, from time.Time, days int) []WeekShare {
	if days < 1 {
		return []WeekShare{{Week: WeekOf(from), Cents: cents}}
	}
	var out []WeekShare
	day := dayOf(from)
	for i := 0; i < days; i++ {
		part := cents / int64(days)
		if int64(i) < cents%int64(days) {
			part++
		}
		w := WeekOf(day)
		if n := len(out); n > 0 && out[n-1].Week == w {
			out[n-1].Cents += part
		} else {
			out = append(out, WeekShare{Week: w, Cents: part})
		}
		day = day.AddDate(0, 0, 1)
	}
	return out
}

// inWeek é a parte de `cents`, repartida em `days` dias desde `from`, que cai na
// semana que começa em `week`.
func inWeek(cents int64, from time.Time, days int, week time.Time) int64 {
	want := week.Format(time.DateOnly)
	for _, s := range WeekShares(cents, from, days) {
		if s.Week == want {
			return s.Cents
		}
	}
	return 0
}

// available is what a new test of `objective` can still spend this week.
func available(all []Test, now time.Time, objective string) int64 {
	if !messagesPool(objective) {
		return salesLeft(all, weekStart(now), now)
	}
	week := committed(all, now.Add(-BudgetWindow), objective)
	month := committed(all, monthStart(now), objective)
	return max(0, min(MessagesWeeklyCapCents-week, MessagesMonthlyCapCents-month))
}

// salesLeft é o que sobra para vendas e seguidores na semana que começa em `week`.
func salesLeft(all []Test, week, now time.Time) int64 {
	return max(0, WeeklyCapCents-salesWeek(all, week, now))
}

// AvailableInWeek é o que sobra para vendas e seguidores na semana AAAA-MM-DD
// (a de agora ou uma futura: a verba da consolidada da semana que vem, ou a parte
// de um teste que passa para a semana seguinte).
func (s *Store) AvailableInWeek(week string) (int64, error) {
	start, ok := WeekStart(week)
	if !ok {
		return 0, ErrInvalidInput
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return 0, err
	}
	return salesLeft(all, start, s.now()), nil
}

// fits diz se a verba de um teste novo cabe: mensagens na verba dela; uma semana
// da consolidada no teto da semana dela; os outros, dia por dia, no teto de cada
// semana que o teste cobre a partir de hoje.
func fits(all []Test, t Test, now time.Time) bool {
	switch {
	case messagesPool(t.Objective):
		return t.BudgetCents <= available(all, now, t.Objective)
	case t.Consolidated:
		start, ok := WeekStart(t.Week)
		if !ok {
			return false
		}
		return t.BudgetCents <= salesLeft(all, start, now)
	}
	for _, sh := range WeekShares(t.BudgetCents, now, t.Days) {
		start, _ := WeekStart(sh.Week)
		if sh.Cents > salesLeft(all, start, now) {
			return false
		}
	}
	return true
}

// Available is what is left this week for sales and followers tests.
func (s *Store) Available() (int64, error) {
	return s.AvailableFor("vendas")
}

// AvailableFor is what is left for a test of this objective (mensagens has its
// own weekly and monthly budget).
func (s *Store) AvailableFor(objective string) (int64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return 0, err
	}
	return available(all, s.now(), objective), nil
}

func (s *Store) Add(t Test) (Test, error) {
	if !Valid(t) {
		return Test{}, ErrInvalidInput
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return Test{}, err
	}
	if !fits(all, t, s.now()) {
		return Test{}, ErrOverBudget
	}
	if t.Consolidated {
		for _, x := range all {
			if x.Consolidated && x.Week == t.Week && (x.Status == StatusPending || x.Status == StatusApproved) {
				return Test{}, ErrDuplicateWeek
			}
		}
	}
	t.ID = randomHex(8)
	t.Token = randomHex(16)
	t.Status = StatusPending
	t.Error, t.Summary, t.SpentCents = "", "", nil
	t.Meta = nil
	t.CreatedAt = s.now()
	t.DecidedAt, t.StartedAt, t.EndsAt, t.FinishedAt = time.Time{}, time.Time{}, time.Time{}, time.Time{}
	all = append(all, t)
	if err := s.persist(all); err != nil {
		return Test{}, err
	}
	return t, nil
}

func (s *Store) List(status string) ([]Test, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return nil, err
	}
	out := make([]Test, 0, len(all))
	for _, t := range all {
		if status == "" || t.Status == status {
			out = append(out, t.Public())
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].CreatedAt.Before(out[j].CreatedAt) })
	return out, nil
}

func (s *Store) update(id string, change func(*Test) error) (Test, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return Test{}, err
	}
	for i := range all {
		if all[i].ID != id {
			continue
		}
		if err := change(&all[i]); err != nil {
			return Test{}, err
		}
		if err := s.persist(all); err != nil {
			return Test{}, err
		}
		return all[i].Public(), nil
	}
	return Test{}, ErrNotFound
}

func (s *Store) Decide(id, token string, approve bool) (Test, error) {
	return s.update(id, func(t *Test) error {
		if token == "" || subtle.ConstantTimeCompare([]byte(token), []byte(t.Token)) != 1 {
			return ErrBadToken
		}
		if t.Status != StatusPending {
			return ErrNotPending
		}
		t.Status = StatusRejected
		if approve {
			t.Status = StatusApproved
		}
		t.DecidedAt = s.now()
		return nil
	})
}

func (s *Store) Started(id string, meta Meta, endsAt time.Time) (Test, error) {
	return s.StartedCarrying(id, meta, endsAt, nil)
}

// StartedCarrying põe o teste no ar. Numa semana da consolidada que continua o
// conjunto de outra (meta.ContinuesFrom), carried são os criativos dos anúncios
// que vieram ativos: entram depois dos criativos do teste, e os criativos novos
// do teste ficam esperando subir no mesmo conjunto.
func (s *Store) StartedCarrying(id string, meta Meta, endsAt time.Time, carried []Creative) (Test, error) {
	return s.update(id, func(t *Test) error {
		if t.Status != StatusApproved || meta.CampaignID == "" || meta.AdSetID == "" || len(meta.Ads) == 0 || endsAt.IsZero() {
			return ErrWrongStatus
		}
		if (meta.ContinuesFrom != "" || len(carried) > 0) && !t.Consolidated {
			return ErrWrongStatus
		}
		if len(t.Creatives)+len(carried) > MaxConsolidatedTotal {
			return ErrTooManyAdsConsolidated
		}
		own := len(t.Creatives)
		for _, c := range carried {
			if c.CarriedFrom == "" {
				return ErrInvalidInput
			}
			t.Creatives = append(t.Creatives, c)
		}
		for _, ad := range meta.Ads {
			if ad.Creative < 0 || ad.Creative >= len(t.Creatives) {
				return ErrInvalidInput
			}
		}
		if meta.ContinuesFrom != "" {
			for i := 0; i < own; i++ {
				if !inMeta(&meta, i) {
					t.Creatives[i].AddedAt = s.now()
				}
			}
		}
		t.Status = StatusRunning
		t.Meta = &meta
		t.StartedAt = s.now()
		t.EndsAt = endsAt
		t.Error = ""
		return nil
	})
}

func (s *Store) SetMeta(id string, meta Meta) (Test, error) {
	return s.update(id, func(t *Test) error {
		if t.Status != StatusRunning || t.Meta == nil || meta.CampaignID != t.Meta.CampaignID {
			return ErrWrongStatus
		}
		t.Meta = &meta
		// O pedido de pausa sai quando o anúncio já está pausado.
		var left []PauseAsk
		for _, a := range t.PauseAsks {
			paused := false
			for _, ad := range meta.Ads {
				if ad.Creative == a.Creative && ad.Paused {
					paused = true
				}
			}
			if !paused {
				left = append(left, a)
			}
		}
		t.PauseAsks = left
		return nil
	})
}

// AddCreative põe um criativo já revisado num teste que está no ar, sem mudar
// campanha, público, evento, verba nem datas: a rodada dos anúncios cria o anúncio
// no mesmo conjunto. Fica no máximo MaxCreatives ativos (contando os que esperam
// subir) e MaxTotalCreatives no total.
func (s *Store) AddCreative(id string, c Creative) (Test, error) {
	c.Review = strings.Join(strings.Fields(c.Review), " ")
	if !validCreative(c) || c.Review == "" || len([]rune(c.Review)) > reviewMax {
		return Test{}, ErrInvalidInput
	}
	return s.update(id, func(t *Test) error {
		if t.Status != StatusRunning || t.Meta == nil {
			return ErrWrongStatus
		}
		if c.Link != "" && t.Objective != "vendas" {
			return ErrInvalidInput
		}
		for i, old := range t.Creatives {
			if refused(*t, i) {
				continue
			}
			if (c.Kind == "post" && old.MediaID == c.MediaID) || (c.Kind != "post" && old.Kind != "post" && old.SHA256 == c.SHA256) {
				return ErrDuplicate
			}
		}
		if t.Consolidated {
			if len(t.Creatives) >= MaxConsolidatedTotal || activeAds(*t)+len(Pending(*t)) >= MaxConsolidatedActive {
				return ErrTooManyAdsConsolidated
			}
		} else if len(t.Creatives) >= MaxTotalCreatives || activeAds(*t)+len(Pending(*t)) >= MaxCreatives {
			return ErrTooManyAds
		}
		c.AddedAt = s.now()
		t.Creatives = append(t.Creatives, c)
		return nil
	})
}

// AskPause pede a pausa de um anúncio (pelo índice do criativo) de um teste no ar,
// deixando sempre pelo menos 1 anúncio ativo. A campanha continua no ar.
func (s *Store) AskPause(id string, creative int, reason string) (Test, error) {
	reason = strings.Join(strings.Fields(reason), " ")
	if reason == "" || len([]rune(reason)) > pauseReasonMax {
		return Test{}, ErrInvalidInput
	}
	return s.update(id, func(t *Test) error {
		if t.Status != StatusRunning || t.Meta == nil {
			return ErrWrongStatus
		}
		found := false
		for _, ad := range t.Meta.Ads {
			if ad.Creative != creative {
				continue
			}
			if ad.Paused {
				return ErrWrongStatus
			}
			found = true
		}
		if !found {
			return ErrNotFound
		}
		if asked(*t, creative) {
			return nil
		}
		if activeAds(*t) <= 1 {
			return ErrLastAd
		}
		t.PauseAsks = append(t.PauseAsks, PauseAsk{Creative: creative, Reason: reason, At: s.now()})
		return nil
	})
}

func (s *Store) Finished(id, summary string) (Test, error) {
	return s.FinishedSpent(id, summary, nil)
}

// FinishedSpent ends a running test with its summary and, when known, the real
// spend in cents.
func (s *Store) FinishedSpent(id, summary string, spentCents *int64) (Test, error) {
	return s.update(id, func(t *Test) error {
		if t.Status != StatusRunning {
			return ErrWrongStatus
		}
		t.Status = StatusDone
		t.Summary = summary
		if spentCents != nil {
			v := max(*spentCents, 0)
			t.SpentCents = &v
		}
		t.FinishedAt = s.now()
		return nil
	})
}

func (s *Store) Failed(id, msg string, meta *Meta) (Test, error) {
	return s.update(id, func(t *Test) error {
		if t.Status != StatusApproved && t.Status != StatusRunning {
			return ErrWrongStatus
		}
		t.Status = StatusFailed
		t.Error = msg
		if meta != nil {
			t.Meta = meta
		}
		t.FinishedAt = s.now()
		return nil
	})
}

func randomHex(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}
