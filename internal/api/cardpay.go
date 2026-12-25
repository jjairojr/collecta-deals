package api

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// Cartão pago no próprio site (Card Payment Brick do Mercado Pago), atrás da
// chave MP_CARTAO_NO_SITE. Desligada, ou sem MP_PUBLIC_KEY, o cartão segue pelo
// Checkout Pro (página do Mercado Pago), como antes. A preferência do Checkout
// Pro é criada nos dois casos: é a reserva quando o formulário não abre.

// maxSiteCardTries limita os envios do formulário por pedido (teste de cartão
// roubado usa muitos envios seguidos).
const maxSiteCardTries = 5

const (
	// cardKeep é quanto tempo a resposta de um envio fica na memória para a repetição.
	cardKeep = time.Hour
	// cardTimeout passa do tempo máximo da chamada ao Mercado Pago.
	cardTimeout = 60 * time.Second
)

var (
	cardMethodRe = regexp.MustCompile(`^[a-z_]{2,30}$`)
	issuerRe     = regexp.MustCompile(`^\d{1,12}$`)
	docTypeRe    = regexp.MustCompile(`^[A-Z]{2,5}$`)

	errNotCardOrder = errors.New("pedido não é no cartão")
	errOrderPaid    = errors.New("pedido já pago")
	errOrderClosed  = errors.New("pedido encerrado")
	errTooManyTries = errors.New("tentativas esgotadas")
	errCardSent     = errors.New("este envio já foi feito")
	errCardOpen     = errors.New("outro envio ainda pode cobrar")
	errSoldOut      = errors.New("item vendido depois da recusa")
	errStockUnknown = errors.New("estoque não conferido")
	errPromoUsedUp  = errors.New("cupom do pedido esgotou depois da recusa")
)

// cardKey é a chave da cobrança. O token do cartão é novo a cada toque em pagar e vale
// uma vez só, então o mesmo toque dá a mesma chave. Vai só o resumo, nunca o token.
func cardKey(orderID, token string) string {
	sum := sha256.Sum256([]byte(orderID + "\n" + token))
	return orderID + "-cartao-" + hex.EncodeToString(sum[:16])
}

type cardSend struct {
	done  chan struct{}
	at    time.Time
	reply *writeReply
}

// cardSends junta os envios repetidos do mesmo toque: só o primeiro cobra, e os outros
// recebem a resposta dele.
type cardSends struct {
	mu   sync.Mutex
	sent map[string]*cardSend
}

func (c *cardSends) open(key string, now time.Time) (send *cardSend, first bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if send = c.sent[key]; send != nil {
		return send, false
	}
	for k, old := range c.sent {
		if now.Sub(old.at) >= cardKeep {
			delete(c.sent, k)
		}
	}
	if c.sent == nil {
		c.sent = map[string]*cardSend{}
	}
	send = &cardSend{done: make(chan struct{}), at: now}
	c.sent[key] = send
	return send, true
}

// cardForm vai ao site junto com o pedido criado, para abrir o formulário.
type cardForm struct {
	PublicKey       string  `json:"publicKey"`
	AmountBRL       float64 `json:"amountBRL"`
	MaxInstallments int     `json:"maxInstallments"`
}

func (s *Server) cardGateway() (mercadopago.CardGateway, bool) {
	if !s.Checkout.CardInSite || s.Checkout.CardPublicKey == "" || s.Checkout.Gateway == nil {
		return nil, false
	}
	gw, ok := s.Checkout.Gateway.(mercadopago.CardGateway)
	return gw, ok
}

func (s *Server) cardFormFor(o orders.Order) *cardForm {
	if o.PaymentMethod != orders.PaymentCard {
		return nil
	}
	if _, ok := s.cardGateway(); !ok {
		return nil
	}
	return &cardForm{PublicKey: s.Checkout.CardPublicKey, AmountBRL: o.Totals.TotalBRL, MaxInstallments: installments(o)}
}

type cardPayInput struct {
	Token           string `json:"token"`
	PaymentMethodID string `json:"paymentMethodId"`
	IssuerID        string `json:"issuerId"`
	Installments    int    `json:"installments"`
	Identification  struct {
		Type   string `json:"type"`
		Number string `json:"number"`
	} `json:"identification"`
	DeviceID  string `json:"deviceId"`
	IPAddress string `json:"ipAddress"`
}

func (in *cardPayInput) clean() string {
	in.Token = strings.TrimSpace(in.Token)
	in.PaymentMethodID = strings.TrimSpace(in.PaymentMethodID)
	in.IssuerID = strings.TrimSpace(in.IssuerID)
	in.Identification.Type = strings.ToUpper(strings.TrimSpace(in.Identification.Type))
	in.Identification.Number = digits(in.Identification.Number)
	switch {
	case in.Token == "" || len(in.Token) > 256:
		return "token do cartão inválido"
	case !cardMethodRe.MatchString(in.PaymentMethodID):
		return "bandeira inválida"
	case in.IssuerID != "" && !issuerRe.MatchString(in.IssuerID):
		return "emissor inválido"
	case in.Identification.Type != "" && !docTypeRe.MatchString(in.Identification.Type):
		return "documento inválido"
	case len(in.Identification.Number) > 14:
		return "documento inválido"
	}
	return ""
}

func cleanIP(raw string) string {
	ip := net.ParseIP(strings.TrimSpace(raw))
	if ip == nil {
		return ""
	}
	return ip.String()
}

func (s *Server) handleOrderCard(w http.ResponseWriter, r *http.Request) {
	if !s.requireStorefront(w, r) {
		return
	}
	gw, ok := s.cardGateway()
	if !ok {
		writeError(w, http.StatusNotFound, map[string]any{"error": "cartao_no_site_desligado"})
		return
	}
	var in cardPayInput
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10)).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, map[string]any{"error": "pedido inválido"})
		return
	}
	if msg := in.clean(); msg != "" {
		writeError(w, http.StatusBadRequest, map[string]any{"error": msg})
		return
	}
	key := cardKey(r.PathValue("id"), in.Token)
	send, first := s.cards.open(key, time.Now())
	if first {
		s.runCard(send, w, r, gw, in, key)
	}
	select {
	case <-send.done:
		send.reply.send(w)
	case <-r.Context().Done():
	}
}

// runCard cobra e guarda a resposta. Quem soltou a conexão pode já estar repetindo o
// envio, então a cobrança segue até o fim.
func (s *Server) runCard(send *cardSend, w http.ResponseWriter, r *http.Request, gw mercadopago.CardGateway, in cardPayInput, key string) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), cardTimeout)
	defer cancel()
	defer close(send.done)
	rec := &replyRecorder{ResponseWriter: w, header: http.Header{}}
	defer func() {
		if p := recover(); p != nil {
			// G889: o valor do panic pode trazer dado do pagamento; vai só o tipo.
			s.logCheckout("cartão no site: erro interno: %s (%T)", cardPanicMark, p)
			rec = &replyRecorder{ResponseWriter: w, header: http.Header{}}
			cardUnknown(rec)
		}
		send.reply = rec.reply()
	}()
	s.payCard(rec, r.WithContext(ctx), gw, in, key)
}

// cardPanicMark marca no registro o panic da cobrança com cartão, sem o valor dele.
const cardPanicMark = "panic_cobranca_cartao"

// cardUnknown responde que o pagamento não terminou e pode ter cobrado.
func cardUnknown(w http.ResponseWriter) {
	writeError(w, http.StatusBadGateway, map[string]any{"error": "pagamento indisponível no momento", "mayHaveCharged": true})
}

// cardBlock diz por que o pedido não recebe pagamento com cartão, ou nil.
func cardBlock(o orders.Order, key string, now time.Time) error {
	if o.PaymentMethod != orders.PaymentCard {
		return errNotCardOrder
	}
	if o.StockPending != nil { // já cobrado, só falta a baixa no estoque
		return errOrderPaid
	}
	switch orders.EffectiveStatus(o, now) {
	case orders.StatusPaid, orders.StatusShipped, orders.StatusDelivered, orders.StatusVault:
		return errOrderPaid
	case orders.StatusPending, orders.StatusFailed:
	default:
		return errOrderClosed
	}
	// Só chega aqui se o servidor reiniciou depois do primeiro envio.
	if slices.Contains(o.MP.SiteCardKeys, key) {
		return errCardSent
	}
	if !o.ExpiresAt.IsZero() && now.After(o.ExpiresAt) {
		return errOrderClosed
	}
	return nil
}

// claimCard confere o que já existe no Mercado Pago e reserva o envio. A reserva vai ao
// disco antes da cobrança, então vale também depois de o servidor reiniciar.
func (s *Server) claimCard(ctx context.Context, id, key string) (orders.Order, error) {
	order, err := s.Checkout.Orders.Get(id)
	if err != nil {
		return orders.Order{}, err
	}
	if err := cardBlock(order, key, time.Now()); err != nil && !errors.Is(err, errCardSent) {
		return orders.Order{}, err
	}
	check := s.checkCard(ctx, order)
	if check.paid {
		return orders.Order{}, errOrderPaid
	}
	return s.Checkout.Orders.TransactWith(id, func(o *orders.Order, others []orders.Order) error {
		now := time.Now()
		if err := cardBlock(*o, key, now); err != nil {
			return err
		}
		// Antes do limite: quem passa dele vai pagar na página do Mercado Pago.
		if check.blocks(o.MP.SiteCardOpen) {
			return errCardOpen
		}
		if o.MP.SiteCardTries >= maxSiteCardTries {
			return errTooManyTries
		}
		// A recusa soltou o estoque. Volta a reservar aqui, na trava em que o envio é
		// registrado, ou não cobra. O prazo do pedido continua o mesmo.
		if o.Status == orders.StatusFailed {
			// Cupons da Collecta só são liberados depois do prazo; se já foram, não cobra.
			if !o.CouponsReleasedAt.IsZero() {
				return errOrderClosed
			}
			// Pedido recusado não conta como uso do cupom da loja: outro pode ter pego o último.
			if o.Promo != nil {
				if rule, ok := s.lookupPromo(o.Promo.Code); ok && rule.MaxUses > 0 && promoUses(others, o.Promo.Code, now) >= rule.MaxUses {
					return errPromoUsedUp
				}
			}
			if err := s.stillInStock(*o, orders.ReservedBy(others, now)); err != nil {
				return err
			}
			o.Status = orders.StatusPending
			o.MP.HeldAfterRefusal = false
		}
		o.MP.SiteCardTries++
		o.MP.SiteCardKeys = append(o.MP.SiteCardKeys, key)
		o.MP.SiteCardOpen = &orders.SiteCardSend{Key: key, At: now}
		return nil
	})
}

// stillInStock confere, como na criação do pedido, se as linhas cabem no estoque de
// agora descontado o que os outros pedidos reservam. Preço não entra: vale o do pedido.
func (s *Server) stillInStock(o orders.Order, others map[string]int) error {
	idx, err := s.buildSKUIndex()
	if err != nil {
		return fmt.Errorf("%w: %v", errStockUnknown, err)
	}
	claims, err := s.packClaims(others)
	if err != nil {
		return fmt.Errorf("%w: %v", errStockUnknown, err)
	}
	in := make([]orderLineInput, 0, len(o.Lines))
	for _, l := range o.Lines {
		in = append(in, orderLineInput{SKU: l.SKU, Qty: l.Qty})
	}
	res, err := resolveLines(in, idx, claims, o.PaymentMethod)
	if err != nil {
		return fmt.Errorf("%w: %v", errStockUnknown, err)
	}
	if len(res.shortages) > 0 {
		return errSoldOut
	}
	return nil
}

func (s *Server) payCard(w http.ResponseWriter, r *http.Request, gw mercadopago.CardGateway, in cardPayInput, key string) {
	order, err := s.claimCard(r.Context(), r.PathValue("id"), key)
	switch {
	case errors.Is(err, orders.ErrNotFound):
		// G1117: JSON com código, como as outras respostas. Nada foi ao Mercado Pago.
		writeError(w, http.StatusNotFound, map[string]any{"error": "pedido_nao_encontrado", "mayHaveCharged": false})
		return
	case errors.Is(err, errOrderPaid):
		writeJSON(w, map[string]any{"status": "approved"})
		return
	case errors.Is(err, errCardSent), errors.Is(err, errCardOpen):
		cardUnknown(w)
		return
	case errors.Is(err, errNotCardOrder), errors.Is(err, errOrderClosed):
		writeError(w, http.StatusConflict, map[string]any{"error": "pedido_encerrado"})
		return
	case errors.Is(err, errTooManyTries):
		writeError(w, http.StatusTooManyRequests, map[string]any{"error": "tentativas_esgotadas"})
		return
	case errors.Is(err, errSoldOut):
		writeError(w, http.StatusConflict, map[string]any{"error": "esgotado", "mayHaveCharged": false})
		return
	case errors.Is(err, errPromoUsedUp):
		writeError(w, http.StatusConflict, map[string]any{"error": "cupom_esgotado", "mayHaveCharged": false})
		return
	case errors.Is(err, errStockUnknown):
		s.logCheckout("cartão no site pedido %s: %v", s.orderTag(r.PathValue("id")), err)
		writeError(w, http.StatusServiceUnavailable, map[string]any{"error": "estoque_indisponivel", "mayHaveCharged": false})
		return
	case err != nil:
		// Falha ao ler ou gravar o pedido antes da cobrança: nada foi cobrado. Sem o
		// mayHaveCharged, o site diria "pode ter sido aprovado, não pague de novo" (G899).
		s.logCheckout("cartão no site pedido %s: %v", s.orderTag(r.PathValue("id")), err)
		writeError(w, http.StatusServiceUnavailable, map[string]any{"error": errInternal, "mayHaveCharged": false})
		return
	}
	n := in.Installments
	if n < 1 {
		n = 1
	}
	if max := installments(order); n > max {
		n = max
	}
	apiURL := strings.TrimRight(s.Checkout.APIURL, "/")
	pay, err := gw.CreateCardPayment(r.Context(), mercadopago.CardPaymentInput{
		OrderID:         order.ID,
		Number:          order.Number,
		AmountBRL:       order.Totals.TotalBRL,
		Token:           in.Token,
		PaymentMethodID: in.PaymentMethodID,
		IssuerID:        in.IssuerID,
		Installments:    n,
		DocType:         in.Identification.Type,
		DocNumber:       in.Identification.Number,
		Items:           preferenceItems(order, apiURL),
		Payer:           s.preferencePayer(order),
		Address:         preferenceAddress(order.Address),
		DeviceID:        cleanDeviceID(in.DeviceID),
		IPAddress:       cleanIP(in.IPAddress),
		NotificationURL: apiURL + "/api/orders/mp-webhook",
		IdempotencyKey:  key,
	})
	if errors.Is(err, mercadopago.ErrNotCharged) {
		s.closeCard(order.ID, key)
	}
	if err != nil {
		s.logCheckout("cartão no site pedido #%d: %v", order.Number, err)
		// mayHaveCharged fala deste envio: só é falso quando com certeza não cobrou.
		if errors.Is(err, mercadopago.ErrCardRequest) {
			writeError(w, http.StatusUnprocessableEntity, map[string]any{"error": "cartao_invalido", "mayHaveCharged": false})
			return
		}
		writeError(w, http.StatusBadGateway, map[string]any{
			"error":          "pagamento indisponível no momento",
			"mayHaveCharged": !errors.Is(err, mercadopago.ErrNotCharged),
		})
		return
	}
	// A resposta é deste envio, mesmo que o Mercado Pago não devolva a chave.
	if pay.SiteKey == "" {
		pay.SiteKey = key
	}
	if err := s.applyPayment(r.Context(), pay.Payment); err != nil {
		s.logCheckout("cartão no site pagamento %d: %v", pay.ID, err)
	}
	if refusedPayment(pay.Status) {
		s.closeCard(order.ID, key)
	} else {
		s.keepCardPayment(order.ID, key, pay.ID)
	}
	s.logCheckout("cartão no site pagamento %d %s (%s) → pedido #%d", pay.ID, pay.Status, pay.StatusDetail, order.Number)
	out := map[string]any{"status": pay.Status, "statusDetail": pay.StatusDetail, "paymentId": pay.ID}
	if pay.ChallengeURL != "" && pay.ChallengeCreq != "" {
		out["challenge"] = map[string]string{"url": pay.ChallengeURL, "creq": pay.ChallengeCreq}
	}
	writeJSON(w, out)
}
