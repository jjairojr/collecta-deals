package postsale

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"opdeals/internal/orders"
	"opdeals/internal/shipping"
)

// Pedido de avaliação no Google (Jairo, 08/12/2026: "Vamos começar a mandar pras
// pessoas que compraram pra avaliar a gente no google"). Vai uma vez por telefone,
// para sempre, a todos que receberam, sem cupom nem brinde (o Google proíbe).
const (
	// ReviewLink abre direto a janela "escrever avaliação" do Perfil da Empresa da
	// Collecta TCG (Rua 10, 163, Setor Oeste), conferido em 08/12/2026.
	ReviewLink = "https://search.google.com/local/writereview?placeid=ChIJX--oWxLxXpMRphppk_hcU48"

	// ReviewAfterDelivery: 2 dias depois de entregue ou retirado.
	ReviewAfterDelivery = 48 * time.Hour
	// ReviewAfterPosting: sem a entrega marcada, 10 dias depois da postagem. O
	// servidor não lê o rastreio dos Correios; "entregue" é o status do painel.
	ReviewAfterPosting = 10 * 24 * time.Hour
	// ReviewLookback: pedidos que ficaram no prazo nos últimos 60 dias (rodada
	// única dos clientes antigos e, depois, o dia a dia).
	ReviewLookback = 60 * 24 * time.Hour
	// ReviewMaxPerRound: 1 por rodada do Atendente. Em 08/12 a rodada de 15 de uma vez
	// fez o Jairo mandar parar; ele religou com "Pode ligar com uns 5 por hora".
	ReviewMaxPerRound = 1
	// ReviewGap: no mínimo 12 minutos entre dois pedidos de avaliação, contados do
	// último envio confirmado (no máximo 5 por hora), e não por rodada.
	ReviewGap = 12 * time.Minute
	// ReviewHoursStart e ReviewHoursEnd: pedidos de avaliação só das 9h às 21h.
	ReviewHoursStart = 9
	ReviewHoursEnd   = 21
	// ReviewReplyWindow: quanto tempo a resposta do cliente cai em posvenda_conversas.
	ReviewReplyWindow = 48 * time.Hour
	// ReviewQuietAfterContact: não manda se a loja falou com o telefone pelo pós-venda
	// nas últimas 24 horas (a avaliação fica para a rodada seguinte).
	ReviewQuietAfterContact = 24 * time.Hour
	// ReviewRecentHandoff: conversa passada para o Jairo nos últimos 14 dias conta
	// como reclamação ou troca em aberto.
	ReviewRecentHandoff = 14 * 24 * time.Hour
	// ReviewLease: item entregue ao Atendente e ainda não confirmado volta depois disso.
	ReviewLease = 10 * time.Minute
	// ReviewHold: o Atendente não mandou (conversa no Humano, reclamação, troca ou
	// falha do WhatsApp Web): tenta de novo depois disso.
	ReviewHold = 3 * 24 * time.Hour
)

// ReviewText é o texto fixo, em 2 balões separados por uma quebra de linha, como as
// outras mensagens do pós-venda. O Atendente cola exatamente este texto.
func ReviewText(fullName string) string {
	greeting := "Oii"
	if first := NiceFirstName(fullName); first != "" {
		greeting += " " + first
	}
	return greeting + ", tudo bem? Seu pedido chegou certinho? 💙\n" +
		"Se puder deixar uma avaliação pra gente no Google, ajuda demais a nossa loja: " + ReviewLink + " 🩷"
}

// NiceFirstName deixa o primeiro nome com a primeira letra maiúscula ("ana" e "ANA"
// viram "Ana").
func NiceFirstName(full string) string {
	first := FirstName(full)
	if first == "" {
		return ""
	}
	r, size := utf8.DecodeRuneInString(first)
	return string(unicode.ToUpper(r)) + strings.ToLower(first[size:])
}

// ReviewDueAt diz quando o pedido do site pode receber o pedido de avaliação, e
// quando ele "chegou" (entrega ou retirada marcada no painel, ou a postagem + 10
// dias). Só pedido enviado ou entregue; retirada só depois de retirada.
func ReviewDueAt(o orders.Order) (due, received time.Time, ok bool) {
	if o.Shipping.ServiceID == shipping.JoinServiceID {
		return time.Time{}, time.Time{}, false
	}
	pickup := o.Shipping.ServiceID == shipping.PickupServiceID
	switch o.Status {
	case orders.StatusDelivered:
		if !o.DeliveredAt.IsZero() {
			received = o.DeliveredAt
			due = o.DeliveredAt.Add(ReviewAfterDelivery)
		}
		if !pickup && !o.ShippedAt.IsZero() {
			if byPost := o.ShippedAt.Add(ReviewAfterPosting); due.IsZero() || byPost.Before(due) {
				due, received = byPost, o.ShippedAt.Add(ReviewAfterPosting-ReviewAfterDelivery)
			}
		}
	case orders.StatusShipped:
		if pickup || o.ShippedAt.IsZero() {
			return time.Time{}, time.Time{}, false
		}
		due = o.ShippedAt.Add(ReviewAfterPosting)
		received = o.ShippedAt.Add(ReviewAfterPosting - ReviewAfterDelivery)
	default:
		return time.Time{}, time.Time{}, false
	}
	return due, received, !due.IsZero()
}

// ReviewHours diz se t está na janela de envio dos pedidos de avaliação (9h às 21h).
func ReviewHours(t time.Time, loc *time.Location) bool {
	h := t.In(loc).Hour()
	return h >= ReviewHoursStart && h < ReviewHoursEnd
}

// ReviewNextSlot diz a partir de quando o próximo pedido de avaliação pode sair,
// pelo último envio confirmado e por um item ainda com o Atendente. Zero: já pode.
func ReviewNextSlot(asks map[string]ReviewAsk, now time.Time) time.Time {
	var next time.Time
	for _, a := range asks {
		if !a.SentAt.IsZero() {
			if t := a.SentAt.Add(ReviewGap); t.After(next) {
				next = t
			}
		}
		if a.Status == ReviewClaimed && a.Busy(now) {
			if t := a.ClaimedAt.Add(ReviewLease); t.After(next) {
				next = t
			}
		}
	}
	if !next.After(now) {
		return time.Time{}
	}
	return next
}

// Pedidos de avaliação já feitos, um por telefone (chave de whatsapp.PhoneKey).
const (
	ReviewClaimed = "claimed" // entregue ao Atendente, esperando confirmação
	ReviewSent    = "sent"
	ReviewFailed  = "failed" // número sem WhatsApp: não tenta de novo
	ReviewHeld    = "held"   // o Atendente não mandou agora: volta depois de HeldUntil
)

type ReviewAsk struct {
	Key            string    `json:"key"`
	Phone          string    `json:"phone"`
	OrderID        string    `json:"orderID"`
	OrderNumber    int       `json:"orderNumber"`
	Status         string    `json:"status"`
	ClaimedAt      time.Time `json:"claimedAt,omitzero"`
	SentAt         time.Time `json:"sentAt,omitzero"`
	HeldUntil      time.Time `json:"heldUntil,omitzero"`
	ConversationID string    `json:"conversationID,omitempty"`
	Error          string    `json:"error,omitempty"`
}

// Final diz se o telefone nunca mais recebe pedido de avaliação: já foi, ou o número
// não tem WhatsApp.
func (a ReviewAsk) Final() bool {
	return a.Status == ReviewSent || a.Status == ReviewFailed
}

// Busy diz se o telefone não pode receber agora: Final, reservado ao Atendente há
// menos que ReviewLease, ou adiado até HeldUntil.
func (a ReviewAsk) Busy(now time.Time) bool {
	switch a.Status {
	case ReviewSent, ReviewFailed:
		return true
	case ReviewClaimed:
		return now.Sub(a.ClaimedAt) < ReviewLease
	case ReviewHeld:
		return now.Before(a.HeldUntil)
	}
	return false
}

var ErrReviewTaken = errors.New("pedido de avaliação já feito, reservado ou adiado para este telefone")

type ReviewStore struct {
	path string
	mu   sync.Mutex
}

func NewReviewStore(path string) *ReviewStore { return &ReviewStore{path: path} }

func (s *ReviewStore) load() ([]ReviewAsk, error) {
	body, err := os.ReadFile(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return []ReviewAsk{}, nil
	}
	if err != nil {
		return nil, err
	}
	var out []ReviewAsk
	if err := json.Unmarshal(body, &out); err != nil {
		return nil, err
	}
	return out, nil
}

func (s *ReviewStore) persist(all []ReviewAsk) error {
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

// List devolve os pedidos de avaliação por chave de telefone.
func (s *ReviewStore) List() (map[string]ReviewAsk, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return nil, err
	}
	out := make(map[string]ReviewAsk, len(all))
	for _, a := range all {
		out[a.Key] = a
	}
	return out, nil
}

// Update muda o registro da chave de telefone (whatsapp.PhoneKey) em fn, criando se
// não existir. Devolve o registro como estava antes e como ficou. Se fn devolver
// erro, nada é gravado.
func (s *ReviewStore) Update(key string, fn func(*ReviewAsk) error) (before, after ReviewAsk, err error) {
	if key == "" {
		return ReviewAsk{}, ReviewAsk{}, errors.New("telefone vazio")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return ReviewAsk{}, ReviewAsk{}, err
	}
	i := -1
	for j := range all {
		if all[j].Key == key {
			i = j
			break
		}
	}
	if i < 0 {
		all = append(all, ReviewAsk{Key: key})
		i = len(all) - 1
	}
	before = all[i]
	rec := before
	if err := fn(&rec); err != nil {
		return before, ReviewAsk{}, err
	}
	rec.Key = key
	all[i] = rec
	if err := s.persist(all); err != nil {
		return before, ReviewAsk{}, err
	}
	return before, rec, nil
}
