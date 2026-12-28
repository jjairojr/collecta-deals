package orders

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"opdeals/internal/logx"
)

var ErrNotFound = errors.New("order not found")

type Status string

const (
	StatusPending   Status = "pending"
	StatusPaid      Status = "paid"
	StatusFailed    Status = "failed"
	StatusExpired   Status = "expired"
	StatusCancelled Status = "cancelled"
	StatusOversold  Status = "oversold"
	StatusShipped   Status = "shipped"
	StatusDelivered Status = "delivered"
	StatusRefunded  Status = "refunded"
)

const ReservationTTL = 2 * time.Hour

type PaymentMethod string

const (
	PaymentAny  PaymentMethod = ""
	PaymentPix  PaymentMethod = "pix"
	PaymentCard PaymentMethod = "card"
)

func ParsePaymentMethod(raw string) (PaymentMethod, bool) {
	switch m := PaymentMethod(raw); m {
	case PaymentAny, PaymentPix, PaymentCard:
		return m, true
	}
	return "", false
}

type Line struct {
	SKU        string   `json:"sku"`
	Game       string   `json:"game"`
	Kind       string   `json:"kind,omitempty"`
	Name       string   `json:"name"`
	Meta       string   `json:"meta,omitempty"`
	Qty        int      `json:"qty"`
	UnitBRL    float64  `json:"unitBRL"`
	ImageURL   string   `json:"imageURL,omitempty"`
	TradeIDs   []string `json:"tradeIDs,omitempty"`
	CardPriced bool     `json:"cardPriced,omitempty"`
	ShipsFrom  string   `json:"shipsFrom,omitempty"`

	ReturnedTradeIDs []string `json:"returnedTradeIDs,omitempty"`
	// Returns é cada devolução de parte desta linha, escolhida no painel.
	Returns []Return `json:"returns,omitempty"`

	Units    int    `json:"units,omitempty"`
	StockSKU string `json:"stockSKU,omitempty"`

	// Slug é o endereço do produto no site na hora do pedido (G1434), o mesmo item_id
	// do view_item. Pedido de antes fica sem.
	Slug string `json:"slug,omitempty"`
}

func (l Line) UnitsPerItem() int {
	if l.Units > 1 {
		return l.Units
	}
	return 1
}

func (l Line) StockUnits() int {
	return l.Qty * l.UnitsPerItem()
}

func (l Line) StockKey() string {
	if l.StockSKU != "" {
		return l.StockSKU
	}
	return l.SKU
}

type Buyer struct {
	Name  string `json:"name"`
	Email string `json:"email"`
	Phone string `json:"phone"`
	CPF   string `json:"cpf"`
}

// AdsContext é o que o Meta pede, sem hash, para uma compra do site enviada pelo
// servidor: o navegador (user agent) e os cookies _fbp e _fbc do Pixel. Leva também
// os ids do GA4 (client_id do cookie _ga e session_id do cookie da sessão), para a
// compra que o servidor manda ao GA cair na mesma pessoa e na mesma visita.
type AdsContext struct {
	UserAgent   string `json:"userAgent,omitempty"`
	FBP         string `json:"fbp,omitempty"`
	FBC         string `json:"fbc,omitempty"`
	GAClientID  string `json:"gaClientId,omitempty"`
	GASessionID string `json:"gaSessionId,omitempty"`
}

var (
	gaClientIDFormat  = regexp.MustCompile(`^\d{1,20}\.\d{1,20}$`)
	gaSessionIDFormat = regexp.MustCompile(`^\d{1,20}$`)
)

// Clean corta tamanhos e descarta cookie fora do formato do Meta (fb.N.N.x) e id
// do GA fora do formato (só dígitos);
// devolve nil quando não sobra nada.
func (a *AdsContext) Clean() *AdsContext {
	if a == nil {
		return nil
	}
	cookie := func(v string) string {
		v = strings.TrimSpace(v)
		if len(v) > 256 || !strings.HasPrefix(v, "fb.") || strings.Count(v, ".") < 3 {
			return ""
		}
		return v
	}
	out := AdsContext{UserAgent: strings.TrimSpace(a.UserAgent), FBP: cookie(a.FBP), FBC: cookie(a.FBC)}
	if id := strings.TrimSpace(a.GAClientID); gaClientIDFormat.MatchString(id) {
		out.GAClientID = id
		// A sessão só vale com a pessoa: sem client_id o GA não junta a visita.
		if sid := strings.TrimSpace(a.GASessionID); gaSessionIDFormat.MatchString(sid) {
			out.GASessionID = sid
		}
	}
	if len(out.UserAgent) > 512 {
		out.UserAgent = out.UserAgent[:512]
	}
	if out == (AdsContext{}) {
		return nil
	}
	return &out
}

type Address struct {
	CEP        string `json:"cep"`
	Street     string `json:"street"`
	Number     string `json:"number"`
	Complement string `json:"complement,omitempty"`
	District   string `json:"district"`
	City       string `json:"city"`
	State      string `json:"state"`
	// Recipient é quem recebe o pacote quando não é quem comprou (presente).
	// Vazio: recebe quem comprou. Só para o painel e a página do pedido: não vai
	// para Mercado Pago, Meta, GA4 nem log.
	Recipient string `json:"recipient,omitempty"`
}

// MaxRecipientLen é o tamanho máximo, em letras, do nome de quem recebe.
const MaxRecipientLen = 80

// CleanRecipient tira caracteres de controle e junta os espaços, como no nome de
// quem comprou. ok é falso quando passa de MaxRecipientLen letras.
func CleanRecipient(s string) (out string, ok bool) {
	s = strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) {
			return ' '
		}
		if !unicode.IsPrint(r) {
			return -1
		}
		return r
	}, s)
	out = strings.Join(strings.Fields(s), " ")
	return out, utf8.RuneCountInString(out) <= MaxRecipientLen
}

type Shipping struct {
	ServiceID   int     `json:"serviceID"`
	ServiceName string  `json:"serviceName"`
	Company     string  `json:"company"`
	PriceBRL    float64 `json:"priceBRL"`
	// CostBRL is the carrier's quoted price for the chosen service, also when the
	// buyer pays nothing (free shipping): the freight the store pays is CostBRL - PriceBRL.
	CostBRL      float64 `json:"costBRL,omitempty"`
	DeliveryDays int     `json:"deliveryDays"`
	JoinOrder    int     `json:"joinOrder,omitempty"`
}

type Totals struct {
	ItemsBRL    float64 `json:"itemsBRL"`
	ShippingBRL float64 `json:"shippingBRL"`
	DiscountBRL float64 `json:"discountBRL"`
	TotalBRL    float64 `json:"totalBRL"`
}

type Coupon struct {
	ID       string  `json:"id"`
	Code     string  `json:"code"`
	ValueBRL float64 `json:"valueBRL"`
}

type Promo struct {
	Code       string  `json:"code"`
	PercentBps int64   `json:"percentBps"`
	ValueBRL   float64 `json:"valueBRL"`
	// SKUs são as linhas que tiveram o desconto, num cupom só de novidades
	// (lote 177). Vazio: o desconto foi sobre todos os itens.
	SKUs []string `json:"skus,omitempty"`
}

type MP struct {
	PreferenceID string `json:"preferenceID,omitempty"`
	InitPoint    string `json:"initPoint,omitempty"`
	PaymentID    int64  `json:"paymentID,omitempty"`
	Status       string `json:"status,omitempty"`
	Method       string `json:"method,omitempty"`
	// StatusDetail é o motivo do Mercado Pago (ex.: cc_rejected_insufficient_amount).
	StatusDetail string `json:"statusDetail,omitempty"`
	// Installments são as parcelas do pagamento acima.
	Installments int `json:"installments,omitempty"`
	// Attempts é cada pagamento que o Mercado Pago avisou para este pedido, com o
	// resultado, inclusive o que não muda o pedido (recusa depois de cancelado).
	Attempts []PaymentAttempt `json:"attempts,omitempty"`
	// CheckedAt é a última vez que o Mercado Pago respondeu à consulta pela
	// referência deste pedido, feita depois que ele venceu sem pagamento.
	CheckedAt time.Time `json:"checkedAt,omitzero"`
	// SiteCardTries conta os envios do formulário de cartão no próprio site.
	SiteCardTries int `json:"siteCardTries,omitempty"`
	// SiteCardKeys são as chaves de cobrança já usadas nesses envios.
	SiteCardKeys []string `json:"siteCardKeys,omitempty"`
	// HeldAfterRefusal: a última recusa veio da página do Mercado Pago, onde a pessoa pode
	// tentar de novo sem o site conferir o estoque. O pedido recusado segue reservando
	// até o prazo. Recusa do cartão no site solta: o site confere antes de cobrar de novo.
	HeldAfterRefusal bool `json:"heldAfterRefusal,omitempty"`
	// SiteCardOpen é o envio que ainda pode cobrar: em andamento ou sem resposta certa.
	// Enquanto existe, o pedido não faz outra cobrança.
	SiteCardOpen *SiteCardSend `json:"siteCardOpen,omitempty"`
	Pix          *PixCharge    `json:"pix,omitempty"`
}

// SiteCardSend é um envio do formulário de cartão. PaymentID só existe quando o Mercado
// Pago respondeu com o pagamento pendente ou em análise.
type SiteCardSend struct {
	Key       string    `json:"key"`
	At        time.Time `json:"at"`
	PaymentID int64     `json:"paymentID,omitempty"`
	// CheckedAt é a última consulta que o servidor fez sozinho, sem outro envio.
	CheckedAt time.Time `json:"checkedAt,omitzero"`
}

type PixCharge struct {
	PaymentID int64     `json:"paymentID"`
	Code      string    `json:"code,omitempty"`
	QRBase64  string    `json:"qrBase64,omitempty"`
	ExpiresAt time.Time `json:"expiresAt"`
}

// PaymentAttempt é um pagamento tentado. Sem dado de cartão nem de quem pagou:
// só o que explica o resultado.
type PaymentAttempt struct {
	PaymentID    int64     `json:"paymentID"`
	Status       string    `json:"status"`
	StatusDetail string    `json:"statusDetail,omitempty"`
	Method       string    `json:"method,omitempty"`
	Type         string    `json:"type,omitempty"` // credit_card, debit_card, bank_transfer...
	Installments int       `json:"installments,omitempty"`
	AmountBRL    float64   `json:"amountBRL,omitempty"`
	OrderStatus  Status    `json:"orderStatus,omitempty"` // situação do pedido no primeiro aviso
	CreatedAt    time.Time `json:"createdAt,omitzero"`    // hora do pagamento no Mercado Pago
	FirstSeenAt  time.Time `json:"firstSeenAt"`
	LastSeenAt   time.Time `json:"lastSeenAt"`
}

// HasApproved diz se algum pagamento deste pedido foi aprovado, mesmo que o pedido
// não tenha virado pago (valor diferente do total, por exemplo).
func (m MP) HasApproved() bool {
	if m.Status == "approved" {
		return true
	}
	for _, a := range m.Attempts {
		if a.Status == "approved" {
			return true
		}
	}
	return false
}

// MayCharge: envio do cartão no site em aberto, ou pagamento em análise no Mercado Pago,
// também o da página dele, que não deixa SiteCardOpen. O Pix sem pagar fica "pending" e não conta.
func (m MP) MayCharge() bool {
	if m.SiteCardOpen != nil || InReview(m.Status) {
		return true
	}
	for _, a := range m.Attempts {
		if InReview(a.Status) {
			return true
		}
	}
	return false
}

// InReview são as situações do Mercado Pago em que o pagamento ainda pode ser aprovado.
func InReview(status string) bool {
	return status == "in_process" || status == "authorized" || status == "in_mediation"
}

// CardReviewHold é quanto tempo depois do prazo o pedido ainda segura o estoque enquanto o
// cartão pode cobrar (G1303). É o mesmo tempo em que o servidor consulta o Mercado Pago
// sozinho (paymentCheckMaxAge).
const CardReviewHold = 72 * time.Hour

// CardHolds diz se o cartão que ainda pode cobrar segura o estoque do pedido (G1303). Solta
// quando o Mercado Pago recusa ou cancela (o pagamento sai da análise e o envio do site se
// fecha) ou CardReviewHold depois do prazo, o que vier antes.
func (o Order) CardHolds(now time.Time) bool {
	return o.MP.MayCharge() && !o.ExpiresAt.IsZero() && now.Before(o.ExpiresAt.Add(CardReviewHold))
}

// appendNote junta uma nota às que o pedido já tem, sem apagar nenhuma.
func appendNote(notes, add string) string {
	if notes == "" {
		return add
	}
	if add == "" {
		return notes
	}
	return notes + "; " + add
}

// MaxPaymentAttempts limita quantas tentativas um pedido guarda (as mais novas).
const MaxPaymentAttempts = 50

// RecordAttempt guarda a tentativa; o aviso repetido do mesmo pagamento só
// atualiza o resultado dela.
func (m *MP) RecordAttempt(a PaymentAttempt, now time.Time) {
	for i := range m.Attempts {
		if m.Attempts[i].PaymentID == a.PaymentID {
			a.FirstSeenAt, a.OrderStatus = m.Attempts[i].FirstSeenAt, m.Attempts[i].OrderStatus
			a.LastSeenAt = now
			m.Attempts[i] = a
			return
		}
	}
	a.FirstSeenAt, a.LastSeenAt = now, now
	m.Attempts = append(m.Attempts, a)
	if over := len(m.Attempts) - MaxPaymentAttempts; over > 0 {
		m.Attempts = append([]PaymentAttempt(nil), m.Attempts[over:]...)
	}
}

// RecordFound guarda uma tentativa achada na consulta pela referência, não num
// aviso. Só situação, motivo e hora. Nunca passa por cima de um resultado mais
// novo: o de um aviso que chegou depois de asked (a hora da pergunta), nem um
// resultado final por um provisório. Devolve se mudou algo.
func (m *MP) RecordFound(a PaymentAttempt, asked, now time.Time) bool {
	for i := range m.Attempts {
		cur := &m.Attempts[i]
		if cur.PaymentID != a.PaymentID {
			continue
		}
		if cur.Status == a.Status && cur.StatusDetail == a.StatusDetail {
			return false
		}
		if cur.LastSeenAt.After(asked) || (!provisional(cur.Status) && provisional(a.Status)) {
			return false
		}
		cur.Status, cur.StatusDetail, cur.LastSeenAt = a.Status, a.StatusDetail, now
		return true
	}
	if len(m.Attempts) >= MaxPaymentAttempts {
		return false
	}
	m.RecordAttempt(PaymentAttempt{
		PaymentID: a.PaymentID, Status: a.Status, StatusDetail: a.StatusDetail, OrderStatus: a.OrderStatus, CreatedAt: a.CreatedAt,
	}, now)
	return true
}

// provisional diz se o Mercado Pago ainda pode mudar esse resultado sozinho.
func provisional(status string) bool {
	switch status {
	case "pending", "in_process", "authorized", "in_mediation", "":
		return true
	}
	return false
}

type Order struct {
	ID     string `json:"id"`
	Number int    `json:"number"`
	Status Status `json:"status"`

	Lines    []Line   `json:"lines"`
	Buyer    Buyer    `json:"buyer"`
	Address  Address  `json:"address"`
	Shipping Shipping `json:"shipping"`
	Totals   Totals   `json:"totals"`
	MP       MP       `json:"mp"`

	PaymentMethod PaymentMethod `json:"paymentMethod,omitempty"`

	CollectaUserID    string    `json:"collectaUserId,omitempty"`
	Coupons           []Coupon  `json:"coupons,omitempty"`
	CouponsReleasedAt time.Time `json:"couponsReleasedAt,omitempty"`
	Promo             *Promo    `json:"promo,omitempty"`

	MarketingOptIn bool `json:"marketingOptIn,omitempty"`
	// MarketingText é a versão do texto da caixa (internal/consent). Fica no pedido
	// para o aceite não se perder se o registro dele falhar.
	MarketingText string `json:"marketingText,omitempty"`

	// Ads é o navegador e os cookies do Meta de quem fez o pedido, para a compra
	// chegar ao Meta pelo servidor (Conversions API) e casar com o Pixel.
	Ads *AdsContext `json:"ads,omitempty"`
	// Origin é de onde veio a visita que fez o pedido (utm, fbclid, gclid, domínio
	// de origem), para o painel e para a compra no GA4.
	Origin *Origin `json:"origin,omitempty"`

	TrackingCode string `json:"trackingCode,omitempty"`
	// TrackingNotified é o código cujo aviso ao cliente terminou e não volta à fila:
	// chegou ou falhou de vez. Falhou de vez quando TrackingFailure está preenchido.
	TrackingNotified   string           `json:"trackingNotified,omitempty"`
	TrackingNotifiedAt time.Time        `json:"trackingNotifiedAt,omitempty"`
	TrackingFailure    *TrackingFailure `json:"trackingFailure,omitempty"`
	TrackingToldByHand *TrackingTold    `json:"trackingToldByHand,omitempty"`
	Notes              string           `json:"notes,omitempty"`

	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
	ExpiresAt   time.Time `json:"expiresAt"`
	PaidAt      time.Time `json:"paidAt,omitempty"`
	ShippedAt   time.Time `json:"shippedAt,omitempty"`
	DeliveredAt time.Time `json:"deliveredAt,omitempty"`

	StockReturnedAt time.Time `json:"stockReturnedAt,omitempty"`

	// ReplacedBy é o número do pedido anterior do mesmo comprador que foi pago e fez este
	// ser cancelado (lote 117). A página diz que este pedido não vale mais.
	ReplacedBy int `json:"replacedBy,omitempty"`

	// SupersededBy é o número do pedido mais novo do mesmo comprador que trocou este
	// quando ele ainda estava aberto (G497, lote 172). O pedido novo pode não estar pago.
	// 0 (ou ausente nos arquivos de antes): não foi trocado.
	SupersededBy int `json:"supersededBy,omitempty"`

	// RecoveryNotifiedAt marca quando o cliente recebeu a mensagem de recuperação
	// do pedido não pago. Uma por pedido.
	RecoveryNotifiedAt time.Time `json:"recoveryNotifiedAt,omitzero"`

	// RecoveryClaimedAt marca quando o servidor liberou o lembrete do Pix ainda
	// válido para envio. Liberado, o pedido não recebe mais a mensagem de expirado,
	// mesmo que a entrega não tenha sido confirmada (RecoveryNotifiedAt).
	RecoveryClaimedAt time.Time `json:"recoveryClaimedAt,omitzero"`

	// CounterSoldAt marca quando o painel vendeu no balcão um item que este
	// pedido reservava no site (lote 151). O pedido segue como está, com a nota
	// CounterSoldNote, e sai da recuperação de pedidos sem pagamento.
	CounterSoldAt time.Time `json:"counterSoldAt,omitzero"`

	// StockPending: o pagamento foi aprovado e a baixa no estoque não gravou (G679).
	StockPending *StockPending `json:"stockPending,omitempty"`

	// Vault e VaultShip são do cofre "Guarda na Collecta" (lote 258, vault.go).
	Vault     *Vault     `json:"vault,omitempty"`
	VaultShip *VaultShip `json:"vaultShip,omitempty"`
}

// TrackingFailure diz que o aviso de rastreio falhou de vez e o cliente não o recebeu
// (G719, lote 227). Ausente não prova que chegou: os pedidos de antes disto não guardavam.
type TrackingFailure struct {
	// Code é o código que não foi avisado. Com outro código no pedido, não vale mais.
	Code   string                `json:"code"`
	At     time.Time             `json:"at"`
	Reason TrackingFailureReason `json:"reason"`
}

// TrackingTold diz que a loja avisou o rastreio por fora e tocou em "Já avisei o cliente"
// (G751, lote 238). Só tira a marca do painel: não é aviso enviado pelo sistema, não entra em
// TrackingNotified e não muda a fila.
type TrackingTold struct {
	// Code é o código avisado. Com outro código no pedido, não vale mais.
	Code string    `json:"code"`
	At   time.Time `json:"at"`
}

// TrackingFailureReason é uma lista fixa: o texto do atendente pode citar o cliente e não
// entra no pedido.
type TrackingFailureReason string

const (
	TrackingNoWhatsApp    TrackingFailureReason = "sem_whatsapp"
	TrackingInvalidNumber TrackingFailureReason = "numero_invalido"
	TrackingOtherReason   TrackingFailureReason = "outro"

	// Estes dois o servidor calcula ao mostrar o pedido no painel e nunca grava (G722).
	TrackingShortPhone TrackingFailureReason = "telefone_incompleto"
	TrackingTooLate    TrackingFailureReason = "passou_do_prazo"
)

// StockPending é o pagamento aprovado que espera a baixa no estoque. O pedido segue
// "pending", mas não vence, não solta a reserva e não pode ser cobrado de novo. As
// unidades que já saíram ficam nas linhas (TradeIDs): a nova tentativa só baixa o resto.
type StockPending struct {
	PaymentID int64     `json:"paymentID"`
	Since     time.Time `json:"since"`
	LastTry   time.Time `json:"lastTry"`
	Tries     int       `json:"tries"`
	// Was e Held são a situação do pedido e se ele reservava o estoque quando o pagamento
	// chegou. A nova tentativa decide com eles, e não com o "pending" de agora.
	Was  Status `json:"was"`
	Held bool   `json:"held,omitempty"`
}

// HoldPaid marca, ou conta mais uma tentativa, do pagamento aprovado sem baixa no estoque.
func (o *Order) HoldPaid(paymentID int64, was Status, held bool, now time.Time) {
	if o.StockPending == nil {
		o.StockPending = &StockPending{PaymentID: paymentID, Since: now, Was: was, Held: held}
	}
	o.StockPending.Tries++
	o.StockPending.LastTry = now
	o.Status = StatusPending
}

// CounterSoldNote é a nota gravada no pedido cujo item reservado foi vendido no balcão.
const CounterSoldNote = "item vendido no balcão"

// MarkCounterSold grava a marca de item vendido no balcão e a nota, uma vez só.
func (o *Order) MarkCounterSold(now time.Time) {
	if !o.CounterSoldAt.IsZero() {
		return
	}
	o.CounterSoldAt = now
	o.Notes = appendNote(o.Notes, CounterSoldNote)
}

// ClearCounterSold desfaz MarkCounterSold: apaga a marca e a nota fixa (a última
// vez que ela aparece). As outras notas ficam. Diz se havia marca.
func (o *Order) ClearCounterSold() bool {
	if o.CounterSoldAt.IsZero() {
		return false
	}
	o.CounterSoldAt = time.Time{}
	parts := strings.Split(o.Notes, "; ")
	for i := len(parts) - 1; i >= 0; i-- {
		if parts[i] == CounterSoldNote {
			parts = append(parts[:i], parts[i+1:]...)
			break
		}
	}
	o.Notes = strings.Join(parts, "; ")
	return true
}

func (o Order) HoldsStock() bool {
	for _, l := range o.Lines {
		if len(l.TradeIDs) > 0 {
			return true
		}
	}
	return false
}

func EffectiveStatus(o Order, now time.Time) Status {
	if o.StockPending != nil { // pago, esperando a baixa: não vence
		return o.Status
	}
	if o.Status == StatusPending && !o.ExpiresAt.IsZero() && now.After(o.ExpiresAt) {
		return StatusExpired
	}
	return o.Status
}

func (o Order) PixPayable(now time.Time) bool {
	pix := o.MP.Pix
	if o.StockPending != nil || pix == nil || pix.Code == "" || !now.Before(pix.ExpiresAt) || EffectiveStatus(o, now) != StatusPending {
		return false
	}
	for _, a := range o.MP.Attempts {
		if a.PaymentID == pix.PaymentID {
			return a.Status == "pending"
		}
	}
	return true
}

var ErrTransition = errors.New("status transition not allowed")

var manualTargets = map[Status][]Status{
	StatusPending:   {StatusCancelled},
	StatusFailed:    {StatusCancelled},
	StatusExpired:   {StatusCancelled},
	StatusOversold:  {StatusPaid, StatusShipped, StatusDelivered, StatusRefunded, StatusCancelled, StatusVault},
	StatusPaid:      {StatusShipped, StatusDelivered, StatusRefunded},
	StatusShipped:   {StatusPaid, StatusDelivered, StatusRefunded},
	StatusDelivered: {StatusPaid, StatusShipped, StatusRefunded},
	StatusRefunded:  {StatusPaid, StatusShipped, StatusDelivered, StatusVault},
	StatusVault:     {StatusDelivered, StatusRefunded},
}

func ManualTargets(from Status) []Status {
	return manualTargets[from]
}

func CanSetStatus(o Order, to Status, now time.Time) error {
	current := EffectiveStatus(o, now)
	if to == current {
		return nil
	}
	// Já foi pago: cancelar deixaria o próximo aviso aprovado reviver o pedido.
	if o.StockPending != nil {
		if to == StatusRefunded {
			return nil
		}
		return ErrTransition
	}
	if err := vaultTransition(o, to); err != nil {
		return err
	}
	for _, s := range manualTargets[current] {
		if s == to {
			return nil
		}
	}
	return ErrTransition
}

func SetStatus(o *Order, to Status, now time.Time) error {
	if err := CanSetStatus(*o, to, now); err != nil {
		return err
	}
	if to == EffectiveStatus(*o, now) {
		return nil
	}
	o.Status = to
	o.StockPending = nil
	switch to {
	case StatusPaid:
		stamp(&o.PaidAt, now)
		o.ShippedAt = time.Time{}
		o.DeliveredAt = time.Time{}
	case StatusShipped:
		stamp(&o.PaidAt, now)
		stamp(&o.ShippedAt, now)
		o.DeliveredAt = time.Time{}
	case StatusDelivered:
		stamp(&o.PaidAt, now)
		stamp(&o.DeliveredAt, now)
	case StatusVault:
		stamp(&o.PaidAt, now)
		o.ShippedAt = time.Time{}
		o.DeliveredAt = time.Time{}
	}
	// Retirada na loja do pedido guardado: ele sai do cofre.
	if to == StatusDelivered && o.Kept() {
		o.Vault.ReleasedAt = now
	}
	return nil
}

func stamp(t *time.Time, now time.Time) {
	if t.IsZero() {
		*t = now
	}
}

// Reserves diz se o pedido segura o estoque agora. Além do pendente e do recusado na página
// do Mercado Pago dentro do prazo, o vencido ou recusado com cartão que ainda pode cobrar
// segue segurando (G1303): se a aprovação chegar, o item ainda está lá.
func (o Order) Reserves(now time.Time) bool {
	switch EffectiveStatus(o, now) {
	case StatusPending:
		return true
	case StatusFailed:
		return (o.MP.HeldAfterRefusal && !o.ExpiresAt.IsZero() && now.Before(o.ExpiresAt)) || o.CardHolds(now)
	case StatusExpired:
		return o.CardHolds(now)
	}
	return false
}

type Store struct {
	path string
	mu   sync.RWMutex
	log  *logx.Logger
}

func NewStore(path string, log *logx.Logger) *Store {
	return &Store{path: path, log: log}
}

func (s *Store) load() ([]Order, error) {
	body, err := os.ReadFile(s.path)
	if err != nil {
		if os.IsNotExist(err) {
			return []Order{}, nil
		}
		return nil, err
	}
	var out []Order
	if err := json.Unmarshal(body, &out); err != nil {
		return nil, err
	}
	return out, nil
}

func (s *Store) persist(all []Order) error {
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	body, err := json.MarshalIndent(all, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, body, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

func (s *Store) List() ([]Order, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	all, err := s.load()
	if err != nil {
		return nil, err
	}
	sort.SliceStable(all, func(i, j int) bool {
		return all[i].CreatedAt.After(all[j].CreatedAt)
	})
	return all, nil
}

func (s *Store) Get(id string) (Order, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	all, err := s.load()
	if err != nil {
		return Order{}, err
	}
	for _, o := range all {
		if o.ID == id {
			return o, nil
		}
	}
	return Order{}, ErrNotFound
}

func (s *Store) Reserved(now time.Time) (map[string]int, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	all, err := s.load()
	if err != nil {
		return nil, err
	}
	return reserved(all, now), nil
}

// ReservedExcept é o Reserved sem as tentativas abertas que mine escolhe: as mesmas que o
// CreateBeside trocaria pelo pedido novo (cancelPending). Assim a cotação e a prévia do
// pedido veem o estoque que o pedido vai ver (G1431).
func (s *Store) ReservedExcept(now time.Time, mine func(Order) bool) (map[string]int, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	all, err := s.load()
	if err != nil {
		return nil, err
	}
	cancelPending(all, mine, "", 0, now)
	return reserved(all, now), nil
}

// ReservedBy soma o estoque que os pedidos reservam agora.
func ReservedBy(all []Order, now time.Time) map[string]int {
	return reserved(all, now)
}

func reserved(all []Order, now time.Time) map[string]int {
	out := make(map[string]int)
	for _, o := range all {
		if !o.Reserves(now) {
			continue
		}
		for _, l := range o.Lines {
			out[l.StockKey()] += l.StockUnits()
		}
	}
	return out
}

func (s *Store) Create(build func(reserved map[string]int, existing []Order) (Order, error)) (Order, error) {
	o, _, err := s.CreateReplacing(func(Order) bool { return false }, "", build)
	return o, err
}

// CreateReplacing cancela as tentativas abertas que match escolhe e grava o pedido novo,
// tudo na mesma trava e de uma vez só (G478). O build já vê as tentativas canceladas: o
// estoque delas fica livre para o pedido novo. Se o build recusar (sem estoque, preço
// mudou) ou a gravação falhar, nada muda e as tentativas anteriores seguem valendo.
// Devolve o pedido novo e as tentativas que ele substituiu.
func (s *Store) CreateReplacing(match func(Order) bool, note string, build func(reserved map[string]int, existing []Order) (Order, error)) (Order, []Order, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return Order{}, nil, err
	}
	now := time.Now()
	// O número do pedido novo vem antes da troca: os trocados guardam qual pedido ficou no
	// lugar deles (G497). Se o build recusar, nada é gravado e o número não é usado.
	number := 0
	for _, e := range all {
		if e.Number > number {
			number = e.Number
		}
	}
	number++
	cancelled := cancelPending(all, match, note, number, now)
	o, err := build(reserved(all, now), all)
	if err != nil {
		return Order{}, nil, err
	}
	o.ID = newID()
	o.Number = number
	o.Status = StatusPending
	o.CreatedAt = now
	o.UpdatedAt = now
	if o.ExpiresAt.IsZero() {
		o.ExpiresAt = now.Add(ReservationTTL)
	}
	all = append(all, o)
	if err := s.persist(all); err != nil {
		return Order{}, nil, err
	}
	return o, cancelled, nil
}

// CreateBeside grava o pedido novo sem cancelar ainda as tentativas que match escolhe
// (G898). O build as vê canceladas, como no CreateReplacing: o estoque delas fica livre
// para o pedido novo. No disco elas seguem como estão, com o Pix e a reserva, até o Replace
// confirmar a troca. Se o pedido novo não chegar ao comprador, nada nelas mudou.
// Até o Replace, o pedido novo conta com um estoque que a anterior ainda segura. Se ela for
// paga nesse meio (Pix), esse estoque não volta: quem chama tem de cancelar o pedido novo
// quando o Replace devolver alguma anterior que ficou (kept).
// A view do build é uma cópia rasa: cancelPending só troca campos de valor dela (status,
// número, nota, hora), nunca o que fica atrás de ponteiro ou fatia, e o que vai ao disco é
// all, sem a troca. Devolve o pedido novo e as tentativas que ele vai trocar, como estavam.
func (s *Store) CreateBeside(match func(Order) bool, build func(reserved map[string]int, existing []Order) (Order, error)) (Order, []Order, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return Order{}, nil, err
	}
	now := time.Now()
	number := 0
	for _, e := range all {
		if e.Number > number {
			number = e.Number
		}
	}
	number++
	view := slices.Clone(all)
	cancelled := cancelPending(view, match, "", number, now)
	o, err := build(reserved(view, now), view)
	if err != nil {
		return Order{}, nil, err
	}
	o.ID = newID()
	o.Number = number
	o.Status = StatusPending
	o.CreatedAt = now
	o.UpdatedAt = now
	if o.ExpiresAt.IsZero() {
		o.ExpiresAt = now.Add(ReservationTTL)
	}
	all = append(all, o)
	if err := s.persist(all); err != nil {
		return Order{}, nil, err
	}
	candidates := make([]Order, 0, len(cancelled))
	for _, c := range cancelled {
		for _, e := range all {
			if e.ID == c.ID {
				candidates = append(candidates, e)
			}
		}
	}
	return o, candidates, nil
}

// Replace cancela, numa trava só, as tentativas ids que ainda estão abertas e que match
// ainda escolhe, como trocadas pelo pedido by (G898). A que foi paga no meio do caminho
// fica como está. Devolve as que cancelou e as que ficaram ainda segurando ou tendo usado
// o estoque (paga, pagamento aprovado, envio de cartão em aberto): com uma destas, o
// estoque que o pedido novo contou como livre não está livre.
func (s *Store) Replace(ids []string, match func(Order) bool, note string, by int) (cancelled, kept []Order, err error) {
	if len(ids) == 0 {
		return nil, nil, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return nil, nil, err
	}
	now := time.Now()
	pick := func(o Order) bool { return slices.Contains(ids, o.ID) && match(o) }
	cancelled = cancelPending(all, pick, note, by, now)
	for _, o := range all {
		if slices.Contains(ids, o.ID) && stillCounts(o, now) {
			kept = append(kept, o)
		}
	}
	if len(cancelled) == 0 {
		return nil, kept, nil
	}
	if err := s.persist(all); err != nil {
		return nil, nil, err
	}
	return cancelled, kept, nil
}

// stillCounts diz se o pedido ainda segura estoque ou já o usou: tudo menos cancelado,
// vencido e recusado que não segura mais.
func stillCounts(o Order, now time.Time) bool {
	switch EffectiveStatus(o, now) {
	case StatusCancelled:
		return false
	case StatusFailed, StatusExpired:
		return o.Reserves(now)
	}
	return true
}

// cancelPending cancela, só na lista em memória, as tentativas pendentes ou recusadas
// que match escolhe. Cada uma guarda em SupersededBy o número do pedido novo, que também
// vai na nota.
func cancelPending(all []Order, match func(Order) bool, note string, by int, now time.Time) []Order {
	var cancelled []Order
	for i := range all {
		status := EffectiveStatus(all[i], now)
		if (status != StatusPending && status != StatusFailed) || !match(all[i]) {
			continue
		}
		// Pedido com pagamento aprovado (de valor errado, por exemplo) não é tentativa
		// abandonada: fica como está, para o balcão ver o dinheiro recebido.
		if all[i].MP.HasApproved() {
			continue
		}
		all[i].Status = StatusCancelled
		all[i].SupersededBy = by
		all[i].Notes = appendNote(all[i].Notes, supersededNote(note, by))
		all[i].UpdatedAt = now
		cancelled = append(cancelled, all[i])
	}
	return cancelled
}

// supersededNote é a nota do pedido trocado, com o número do pedido novo.
func supersededNote(note string, by int) string {
	if note == "" {
		return fmt.Sprintf("trocado pelo pedido #%d", by)
	}
	return fmt.Sprintf("%s, o pedido #%d", note, by)
}

func (s *Store) Update(id string, mut func(*Order)) (Order, error) {
	return s.Transact(id, func(o *Order) error {
		mut(o)
		return nil
	})
}

func (s *Store) Transact(id string, fn func(*Order) error) (Order, error) {
	return s.TransactWith(id, func(o *Order, _ []Order) error { return fn(o) })
}

// TransactWith é o Transact que também recebe os outros pedidos, lidos na mesma trava:
// o que fn decidir com eles (estoque, cupom) não disputa com outro pedido.
func (s *Store) TransactWith(id string, fn func(o *Order, others []Order) error) (Order, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return Order{}, err
	}
	for i := range all {
		if all[i].ID != id {
			continue
		}
		if err := fn(&all[i], slices.Delete(slices.Clone(all), i, i+1)); err != nil {
			return Order{}, err
		}
		all[i].ID = id
		all[i].UpdatedAt = time.Now()
		if err := s.persist(all); err != nil {
			return Order{}, err
		}
		return all[i], nil
	}
	return Order{}, ErrNotFound
}

// TransactAll é o Transact que também pode mudar os outros pedidos, na mesma trava.
// others aponta para os pedidos guardados: o que fn mudar neles é gravado junto.
func (s *Store) TransactAll(id string, fn func(o *Order, others []*Order) error) (Order, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return Order{}, err
	}
	for i := range all {
		if all[i].ID != id {
			continue
		}
		others := make([]*Order, 0, len(all)-1)
		for j := range all {
			if j != i {
				others = append(others, &all[j])
			}
		}
		if err := fn(&all[i], others); err != nil {
			return Order{}, err
		}
		all[i].ID = id
		all[i].UpdatedAt = time.Now()
		if err := s.persist(all); err != nil {
			return Order{}, err
		}
		return all[i], nil
	}
	return Order{}, ErrNotFound
}

func newID() string {
	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		return hex.EncodeToString([]byte(time.Now().Format("150405.000000")))
	}
	return hex.EncodeToString(b[:])
}
