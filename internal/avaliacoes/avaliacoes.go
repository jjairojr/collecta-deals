// Package avaliacoes guarda as avaliações que os clientes deixam no site depois de
// receber o pedido (lote 257). Uma por pedido, aberta por um link com token aleatório
// que só aparece na página do pedido. Nada aqui manda mensagem a ninguém.
//
// Verdade: só entra avaliação enviada pelo próprio cliente pelo link. Não há como
// importar, inventar ou criar avaliação de exemplo por aqui.
//
// O arquivo é separado de data/reviews.json, que é do pós-venda (pedido de avaliação
// no Google) e não tem nada a ver com este.
package avaliacoes

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"
)

const (
	// MaxComment é o tamanho máximo do comentário, em letras.
	MaxComment = 1000
	// MaxReply é o tamanho máximo da resposta da loja, em letras.
	MaxReply = 1000
	// LatestPublic é quantas avaliações visíveis o site mostra no bloco da loja.
	LatestPublic = 5
	// LowStars é a nota mais alta que acende o contador do painel (1 a 3).
	LowStars = 3

	tokenBytes = 16 // 128 bits
	tokenLen   = tokenBytes * 2

	ReasonSpam   = "spam"
	ReasonOffend = "ofensa"
)

var (
	ErrToken    = errors.New("token inválido")
	ErrDone     = errors.New("você já avaliou este pedido")
	ErrNotFound = errors.New("avaliação não encontrada")
	ErrStars    = errors.New("nota inválida")
	ErrComment  = errors.New("comentário longo demais")
	ErrLink     = errors.New("comentário com link")
	ErrItem     = errors.New("item inválido")
	ErrReason   = errors.New("motivo inválido")
	ErrReply    = errors.New("resposta inválida")
)

// ItemStars é a nota de um item do pedido: "a carta chegou como no anúncio?".
type ItemStars struct {
	// Line é a posição do item no pedido (0, 1, ...).
	Line     int    `json:"linha"`
	SKU      string `json:"sku"`
	StockSKU string `json:"stockSku,omitempty"`
	Name     string `json:"nome"`
	Stars    int    `json:"nota"`
}

type Reply struct {
	Text string    `json:"texto"`
	At   time.Time `json:"em"`
}

type Hidden struct {
	Reason string    `json:"motivo"`
	At     time.Time `json:"em"`
}

// Review é o que o cliente mandou, mais o que o painel fez com ela.
type Review struct {
	Stars   int         `json:"nota"`
	Comment string      `json:"comentario,omitempty"`
	Items   []ItemStars `json:"itens,omitempty"`
	// DisplayName é só o primeiro nome e a inicial do sobrenome ("Maria S.").
	DisplayName string `json:"nomeExibido"`
	// City é "Cidade-UF" quando o pedido tem os dois.
	City string    `json:"cidade,omitempty"`
	At   time.Time `json:"em"`

	Reply  *Reply  `json:"resposta,omitempty"`
	Hidden *Hidden `json:"oculta,omitempty"`
	// SeenAt é quando o painel viu a avaliação (apaga o contador das notas baixas).
	SeenAt time.Time `json:"vistaEm,omitzero"`
}

// Entry é o link de um pedido e, depois de enviada, a avaliação dele.
type Entry struct {
	OrderID     string    `json:"pedidoId"`
	OrderNumber int       `json:"pedidoNumero"`
	Token       string    `json:"token"`
	CreatedAt   time.Time `json:"criadoEm"`
	Review      *Review   `json:"avaliacao,omitempty"`
}

// Visible diz se a avaliação existe e não foi oculta.
func (e Entry) Visible() bool { return e.Review != nil && e.Review.Hidden == nil }

type file struct {
	Entries []Entry `json:"entradas"`
}

// Store guarda o arquivo. Só acrescenta: nada aqui apaga uma avaliação.
type Store struct {
	path string
	mu   sync.RWMutex
}

func NewStore(path string) *Store { return &Store{path: path} }

func (s *Store) load() (file, error) {
	var f file
	data, err := os.ReadFile(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return f, nil
	}
	if err != nil {
		return f, err
	}
	if len(strings.TrimSpace(string(data))) == 0 {
		return f, nil
	}
	if err := json.Unmarshal(data, &f); err != nil {
		return f, err
	}
	return f, nil
}

func (s *Store) persist(f file) error {
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	data, err := json.MarshalIndent(f, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

func newToken() (string, error) {
	b := make([]byte, tokenBytes)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

// ValidToken diz se o texto tem a forma de um token (32 letras hexadecimais).
func ValidToken(t string) bool {
	if len(t) != tokenLen {
		return false
	}
	for _, c := range t {
		if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f') {
			return false
		}
	}
	return true
}

// TokenFor devolve o token do pedido, criando um na primeira vez. done diz se o
// pedido já foi avaliado. Quem chama confere antes se o pedido pode ser avaliado.
func (s *Store) TokenFor(orderID string, orderNumber int, now time.Time) (token string, done bool, err error) {
	if orderID == "" {
		return "", false, ErrNotFound
	}
	s.mu.RLock()
	f, err := s.load()
	s.mu.RUnlock()
	if err != nil {
		return "", false, err
	}
	for _, e := range f.Entries {
		if e.OrderID == orderID {
			return e.Token, e.Review != nil, nil
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	f, err = s.load()
	if err != nil {
		return "", false, err
	}
	for _, e := range f.Entries {
		if e.OrderID == orderID {
			return e.Token, e.Review != nil, nil
		}
	}
	token, err = newToken()
	if err != nil {
		return "", false, err
	}
	f.Entries = append(f.Entries, Entry{OrderID: orderID, OrderNumber: orderNumber, Token: token, CreatedAt: now.UTC()})
	if err := s.persist(f); err != nil {
		return "", false, err
	}
	return token, false, nil
}

// ByToken acha a entrada do token. Token fora da forma ou desconhecido: ErrToken.
func (s *Store) ByToken(token string) (Entry, error) {
	if !ValidToken(token) {
		return Entry{}, ErrToken
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	f, err := s.load()
	if err != nil {
		return Entry{}, err
	}
	for _, e := range f.Entries {
		if e.Token == token {
			return e, nil
		}
	}
	return Entry{}, ErrToken
}

// Submit grava a avaliação do token, uma vez só. A segunda dá ErrDone.
func (s *Store) Submit(token string, r Review) (Entry, error) {
	if !ValidToken(token) {
		return Entry{}, ErrToken
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	f, err := s.load()
	if err != nil {
		return Entry{}, err
	}
	for i := range f.Entries {
		if f.Entries[i].Token != token {
			continue
		}
		if f.Entries[i].Review != nil {
			return Entry{}, ErrDone
		}
		r.Reply, r.Hidden, r.SeenAt = nil, nil, time.Time{}
		r.At = r.At.UTC()
		f.Entries[i].Review = &r
		if err := s.persist(f); err != nil {
			return Entry{}, err
		}
		return f.Entries[i], nil
	}
	return Entry{}, ErrToken
}

// Reviewed é toda entrada com avaliação, da mais nova para a mais velha.
func (s *Store) Reviewed() ([]Entry, error) {
	s.mu.RLock()
	f, err := s.load()
	s.mu.RUnlock()
	if err != nil {
		return nil, err
	}
	out := make([]Entry, 0, len(f.Entries))
	for _, e := range f.Entries {
		if e.Review != nil {
			out = append(out, e)
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Review.At.After(out[j].Review.At) })
	return out, nil
}

// update muda a avaliação do pedido, com o arquivo travado.
func (s *Store) update(orderID string, change func(*Review) error) (Entry, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	f, err := s.load()
	if err != nil {
		return Entry{}, err
	}
	for i := range f.Entries {
		if f.Entries[i].OrderID != orderID || f.Entries[i].Review == nil {
			continue
		}
		if err := change(f.Entries[i].Review); err != nil {
			return Entry{}, err
		}
		if err := s.persist(f); err != nil {
			return Entry{}, err
		}
		return f.Entries[i], nil
	}
	return Entry{}, ErrNotFound
}

// SetReply grava a resposta pública da loja. Texto vazio tira a resposta.
func (s *Store) SetReply(orderID, text string, now time.Time) (Entry, error) {
	text = cleanText(text)
	if utf8.RuneCountInString(text) > MaxReply {
		return Entry{}, ErrReply
	}
	return s.update(orderID, func(r *Review) error {
		if text == "" {
			r.Reply = nil
			return nil
		}
		r.Reply = &Reply{Text: text, At: now.UTC()}
		return nil
	})
}

// Hide oculta a avaliação do site. Só por spam ou ofensa, nunca por nota baixa.
func (s *Store) Hide(orderID, reason string, now time.Time) (Entry, error) {
	if reason != ReasonSpam && reason != ReasonOffend {
		return Entry{}, ErrReason
	}
	return s.update(orderID, func(r *Review) error {
		r.Hidden = &Hidden{Reason: reason, At: now.UTC()}
		return nil
	})
}

// Show volta a mostrar uma avaliação oculta.
func (s *Store) Show(orderID string) (Entry, error) {
	return s.update(orderID, func(r *Review) error {
		r.Hidden = nil
		return nil
	})
}

// MarkSeen marca como vistas todas as avaliações ainda não vistas e diz quantas.
func (s *Store) MarkSeen(now time.Time) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	f, err := s.load()
	if err != nil {
		return 0, err
	}
	n := 0
	for i := range f.Entries {
		if r := f.Entries[i].Review; r != nil && r.SeenAt.IsZero() {
			r.SeenAt = now.UTC()
			n++
		}
	}
	if n == 0 {
		return 0, nil
	}
	return n, s.persist(f)
}

// LowUnseen conta as notas de 1 a 3 que o painel ainda não viu.
func (s *Store) LowUnseen() (int, error) {
	all, err := s.Reviewed()
	if err != nil {
		return 0, err
	}
	n := 0
	for _, e := range all {
		if e.Review.Stars <= LowStars && e.Review.SeenAt.IsZero() {
			n++
		}
	}
	return n, nil
}

// Summary é o que o site mostra da loja: média e total das avaliações visíveis e
// as mais recentes. Com zero avaliações, Count é 0 e Latest vem vazio.
type Summary struct {
	Average float64 `json:"media"`
	Count   int     `json:"total"`
	Latest  []Entry `json:"-"`
}

// StoreSummary calcula a nota da loja só com avaliações visíveis.
func StoreSummary(all []Entry) Summary {
	var out Summary
	sum := 0
	for _, e := range all {
		if !e.Visible() {
			continue
		}
		sum += e.Review.Stars
		out.Count++
		if len(out.Latest) < LatestPublic {
			out.Latest = append(out.Latest, e)
		}
	}
	if out.Count > 0 {
		out.Average = round1(float64(sum) / float64(out.Count))
	}
	return out
}

// ProductRating é a nota de um produto e as notas que formam ela.
type ProductRating struct {
	Average float64
	Count   int
	// Ratings são as notas deste produto, da mais nova para a mais velha, com a
	// avaliação de onde vieram.
	Ratings []ProductStars
}

type ProductStars struct {
	Stars int
	Entry Entry
}

// ForProduct calcula a nota do produto só com as notas dadas a este produto, em
// avaliações visíveis. A nota da loja não entra.
func ForProduct(all []Entry, sku string) ProductRating {
	var out ProductRating
	sku = strings.ToLower(strings.TrimSpace(sku))
	if sku == "" {
		return out
	}
	sum := 0
	for _, e := range all {
		if !e.Visible() {
			continue
		}
		for _, it := range e.Review.Items {
			if it.Stars < 1 || (strings.ToLower(it.SKU) != sku && strings.ToLower(it.StockSKU) != sku) {
				continue
			}
			sum += it.Stars
			out.Count++
			out.Ratings = append(out.Ratings, ProductStars{Stars: it.Stars, Entry: e})
			break
		}
	}
	if out.Count > 0 {
		out.Average = round1(float64(sum) / float64(out.Count))
	}
	return out
}

func round1(v float64) float64 {
	return float64(int(v*10+0.5)) / 10
}

// DisplayName devolve o primeiro nome e a inicial do sobrenome: "Maria S.".
func DisplayName(full string) string {
	parts := strings.Fields(cleanText(full))
	if len(parts) == 0 {
		return "Cliente"
	}
	first := titleWord(parts[0])
	if len(parts) == 1 {
		return first
	}
	last := parts[len(parts)-1]
	r, _ := utf8.DecodeRuneInString(last)
	if !unicode.IsLetter(r) {
		return first
	}
	return first + " " + string(unicode.ToUpper(r)) + "."
}

func titleWord(w string) string {
	r, size := utf8.DecodeRuneInString(w)
	return string(unicode.ToUpper(r)) + strings.ToLower(w[size:])
}

// CityLabel devolve "Cidade-UF" só quando o pedido tem os dois.
func CityLabel(city, state string) string {
	city = strings.Join(strings.Fields(cleanText(city)), " ")
	state = strings.ToUpper(strings.TrimSpace(state))
	if city == "" || len(state) != 2 {
		return ""
	}
	return city + "-" + state
}

var (
	// linkAlways é link em qualquer caixa: http(s)://, www., wa.me e palavra.com.br.
	linkAlways = regexp.MustCompile(`(?i)https?://|\bwww\.|\bwa\.me\b|\b[a-z0-9-]+\.com\.br\b`)
	// linkEnds são os finais de domínio que contam como link.
	linkEnds = map[string]bool{"com": true, "net": true, "org": true, "br": true, "io": true, "ly": true, "gg": true, "xyz": true,
		"app": true, "site": true, "shop": true, "store": true, "link": true, "info": true}
)

// HasLink diz se o texto parece ter um link. Ponto colado no começo da frase seguinte
// ("Gostei muito.Com certeza volto") não é link: final com só a primeira letra maiúscula
// é palavra (lote 257 A3). Em minúscula ou tudo em maiúscula (golpe.com, site.COM) é.
//
// Cada ponto é conferido sozinho, pelo caractere colado antes dele e pelo final depois,
// para que um subdomínio (m.facebook.com, loja.golpe.com) não esconda o .com.
func HasLink(s string) bool {
	if linkAlways.MatchString(s) {
		return true
	}
	for i := 1; i < len(s); i++ {
		if s[i] != '.' || !isHostByte(s[i-1]) {
			continue
		}
		j := i + 1
		for j < len(s) && isASCIILetter(s[j]) {
			j++
		}
		end := s[i+1 : j]
		if end == "" || (j < len(s) && isWordByte(s[j])) {
			continue
		}
		known := linkEnds[strings.ToLower(end)]
		if j < len(s) && s[j] == '/' && len(end) >= 2 && (known || !startsSentence(end)) {
			// Domínio com caminho (golpe.xyz/oferta, Loja.Site/promo); "certinho.Carta/caixa" é frase.
			return true
		}
		if known && !startsSentence(end) {
			return true
		}
	}
	return false
}

// isHostByte diz se o caractere pode fechar o nome antes do ponto: letra sem acento, número ou hífen.
func isHostByte(c byte) bool { return isASCIILetter(c) || (c >= '0' && c <= '9') || c == '-' }

func isASCIILetter(c byte) bool { return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') }

// isWordByte espelha o \b do Go: o final só conta se depois dele não vier letra, número ou _.
func isWordByte(c byte) bool { return isASCIILetter(c) || (c >= '0' && c <= '9') || c == '_' }

// startsSentence diz se a palavra tem só a primeira letra maiúscula (Com, Site, Br).
func startsSentence(w string) bool {
	return w[0] >= 'A' && w[0] <= 'Z' && w[1:] == strings.ToLower(w[1:])
}

// cleanText tira caracteres de controle (menos quebra de linha) e espaços nas pontas.
func cleanText(s string) string {
	s = strings.Map(func(r rune) rune {
		if r == '\n' {
			return r
		}
		if r == '\t' || r == '\r' {
			return ' '
		}
		if unicode.IsControl(r) || (!unicode.IsPrint(r) && !unicode.IsSpace(r)) {
			return -1
		}
		return r
	}, s)
	return strings.TrimSpace(s)
}

// CleanComment limpa o comentário e confere tamanho e link.
func CleanComment(s string) (string, error) {
	s = cleanText(s)
	if utf8.RuneCountInString(s) > MaxComment {
		return "", ErrComment
	}
	if HasLink(s) {
		return "", ErrLink
	}
	return s, nil
}
