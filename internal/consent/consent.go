// Package consent guarda quem aceitou receber novidades da Collecta no WhatsApp e
// quem saiu. Só o telefone e o histórico de escolhas: sem nome, e-mail ou CPF. Comprar
// não é aceite, e a última escolha vale.
package consent

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"

	"opdeals/internal/whatsapp"
)

const (
	ActionAccept = "aceite"
	ActionLeave  = "saida"

	SourceCheckout = "checkout"
	SourceChat     = "conversa"
	SourcePanel    = "painel"
)

// Texts são os textos que já pediram o aceite. A versão gravada diz qual deles a
// pessoa leu; texto mostrado ao cliente nunca muda sem versão nova.
var Texts = map[string]string{
	// Caixa do checkout de 02/11/2026 até a troca pelo checkout-2.
	"checkout-1": "Quero receber ofertas da Collecta pelo WhatsApp",
	"checkout-2": "Quero receber novidades e ofertas da Collecta no WhatsApp. Posso sair quando quiser.",
}

// VersionBeforeTag é a versão de quem manda o aceite sem dizer o texto: o site
// antigo, aberto antes da troca.
const VersionBeforeTag = "checkout-1"

var (
	ErrPhone   = errors.New("telefone inválido")
	ErrVersion = errors.New("versão do texto desconhecida")
	ErrSource  = errors.New("origem desconhecida")
)

type Event struct {
	At     time.Time `json:"em"`
	Action string    `json:"acao"`
	Source string    `json:"origem"`
	// Version é o texto aceito (só no aceite).
	Version string `json:"versao,omitempty"`
	// Order é o número do pedido em que a caixa foi marcada.
	Order int `json:"pedido,omitempty"`
}

type Contact struct {
	// Key junta o mesmo número com e sem 55 e com e sem o nono dígito.
	Key    string  `json:"chave"`
	Phone  string  `json:"telefone"`
	Events []Event `json:"historico"`
}

func (c Contact) last() Event {
	if len(c.Events) == 0 {
		return Event{}
	}
	return c.Events[len(c.Events)-1]
}

// Active diz se a última escolha foi aceitar.
func (c Contact) Active() bool { return c.last().Action == ActionAccept }

// insert põe a escolha no lugar dela na ordem do tempo: um aceite gravado com atraso
// não passa por cima de uma saída mais nova. Devolve se mudou alguma coisa; repetir a
// escolha anterior, ou o mesmo pedido, não muda.
func (c *Contact) insert(ev Event) bool {
	at := len(c.Events)
	for at > 0 && c.Events[at-1].At.After(ev.At) {
		at--
	}
	if at > 0 && c.Events[at-1].Action == ev.Action && c.Events[at-1].Version == ev.Version {
		return false
	}
	for _, e := range c.Events {
		if ev.Order != 0 && e.Order == ev.Order && e.Action == ev.Action && e.Version == ev.Version {
			return false
		}
	}
	c.Events = append(c.Events[:at], append([]Event{ev}, c.Events[at:]...)...)
	return true
}

type Summary struct {
	Active   int            `json:"ativos"`
	Left     int            `json:"sairam"`
	BySource map[string]int `json:"ativosPorOrigem"`
	ByText   map[string]int `json:"ativosPorTexto"`
}

type Store struct {
	path string
	mu   sync.RWMutex
}

func NewStore(path string) *Store { return &Store{path: path} }

func (s *Store) load() ([]Contact, error) {
	body, err := os.ReadFile(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var out []Contact
	if err := json.Unmarshal(body, &out); err != nil {
		return nil, err
	}
	return out, nil
}

func (s *Store) persist(all []Contact) error {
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

// Key devolve a chave do telefone, ou erro se não for um número brasileiro com DDD.
func Key(phone string) (string, error) {
	k := whatsapp.PhoneKey(phone)
	if len(k) != 10 || k[0] == '0' {
		return "", ErrPhone
	}
	return k, nil
}

// Accept registra um aceite. Repetir o mesmo aceite não cria linha nova.
func (s *Store) Accept(phone, source, version string, order int, at time.Time) error {
	if source != SourceCheckout && source != SourceChat {
		return ErrSource
	}
	if _, ok := Texts[version]; !ok {
		return ErrVersion
	}
	return s.record(phone, Event{At: at, Action: ActionAccept, Source: source, Version: version, Order: order})
}

// Leave registra a saída, também de quem nunca aceitou: fica fora até aceitar de novo.
func (s *Store) Leave(phone, source string, at time.Time) error {
	if source != SourceChat && source != SourcePanel {
		return ErrSource
	}
	return s.record(phone, Event{At: at, Action: ActionLeave, Source: source})
}

func (s *Store) record(phone string, ev Event) error {
	key, err := Key(phone)
	if err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return err
	}
	for i := range all {
		if all[i].Key != key {
			continue
		}
		if !all[i].insert(ev) {
			return nil
		}
		all[i].Phone = whatsapp.BrazilE164(phone)
		return s.persist(all)
	}
	all = append(all, Contact{Key: key, Phone: whatsapp.BrazilE164(phone), Events: []Event{ev}})
	return s.persist(all)
}

// Active diz se o dono do telefone quer receber novidades agora.
func (s *Store) Active(phone string) (bool, error) {
	key, err := Key(phone)
	if err != nil {
		return false, err
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	all, err := s.load()
	if err != nil {
		return false, err
	}
	for _, c := range all {
		if c.Key == key {
			return c.Active(), nil
		}
	}
	return false, nil
}

// Old é um aceite que o pedido guardou e o registro ainda não tem.
type Old struct {
	Phone   string
	Version string
	Order   int
	At      time.Time
}

// ImportResult é só contagem.
type ImportResult struct {
	Before   int `json:"ativosAntes"`
	Orders   int `json:"pedidosComAceite"`
	Added    int `json:"pessoasIncluidas"`
	Already  int `json:"pedidosJaRegistrados"`
	LeftOut  int `json:"pedidosDeQuemSaiu"`
	BadPhone int `json:"telefoneInvalido"`
	NoDate   int `json:"semData"`
	NoText   int `json:"semVersaoDoTexto"`
	After    int `json:"ativosDepois"`
}

// Import inclui aceites antigos com a data, a origem e o texto do pedido. Quem já saiu
// alguma vez fica fora, qualquer que seja a data. Rodar de novo não muda nada. Sem
// apply, só conta. Grava tudo de uma vez: ou entra a lista inteira, ou nada.
func (s *Store) Import(list []Old, apply bool) (ImportResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var r ImportResult
	all, err := s.load()
	if err != nil {
		return r, err
	}
	index := make(map[string]int, len(all))
	for i, c := range all {
		index[c.Key] = i
		if c.Active() {
			r.Before++
		}
	}
	sorted := append([]Old(nil), list...)
	sort.SliceStable(sorted, func(i, j int) bool { return sorted[i].At.Before(sorted[j].At) })
	changed := false
	for _, o := range sorted {
		r.Orders++
		key, err := Key(o.Phone)
		_, known := Texts[o.Version]
		switch {
		case err != nil:
			r.BadPhone++
			continue
		case o.At.IsZero():
			r.NoDate++
			continue
		case !known:
			r.NoText++
			continue
		}
		i, ok := index[key]
		if ok && all[i].everLeft() {
			r.LeftOut++
			continue
		}
		if !ok {
			i = len(all)
			index[key] = i
			all = append(all, Contact{Key: key, Phone: whatsapp.BrazilE164(o.Phone)})
			r.Added++
		}
		if !all[i].insert(Event{At: o.At, Action: ActionAccept, Source: SourceCheckout, Version: o.Version, Order: o.Order}) {
			r.Already++
			continue
		}
		changed = true
	}
	for _, c := range all {
		if c.Active() {
			r.After++
		}
	}
	if !apply || !changed {
		return r, nil
	}
	return r, s.persist(all)
}

func (c Contact) everLeft() bool {
	for _, e := range c.Events {
		if e.Action == ActionLeave {
			return true
		}
	}
	return false
}

// Summary conta, sem listar ninguém.
func (s *Store) Summary() (Summary, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := Summary{BySource: map[string]int{}, ByText: map[string]int{}}
	all, err := s.load()
	if err != nil {
		return out, err
	}
	for _, c := range all {
		if !c.Active() {
			out.Left++
			continue
		}
		out.Active++
		out.BySource[c.last().Source]++
		out.ByText[c.last().Version]++
	}
	return out, nil
}

// Known devolve as chaves que já escolheram alguma vez.
func (s *Store) Known() (map[string]bool, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	all, err := s.load()
	if err != nil {
		return nil, err
	}
	out := make(map[string]bool, len(all))
	for _, c := range all {
		out[c.Key] = true
	}
	return out, nil
}

// Left devolve as chaves cuja última escolha foi sair.
func (s *Store) Left() (map[string]bool, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	all, err := s.load()
	if err != nil {
		return nil, err
	}
	out := map[string]bool{}
	for _, c := range all {
		if c.last().Action == ActionLeave {
			out[c.Key] = true
		}
	}
	return out, nil
}
