package api

import (
	"fmt"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"opdeals/internal/consent"
	"opdeals/internal/conversations"
	"opdeals/internal/orders"
	"opdeals/internal/postsale"
	"opdeals/internal/whatsapp"
)

// Pedido de avaliação no Google, pela fila do posvenda_envios. Um por telefone, para
// sempre, a todos que receberam um pedido do site. Os pedidos da Liga ficam de fora:
// a Liga não diz quando o pacote foi postado.

type reviewCandidate struct {
	Order      orders.Order
	Key        string
	DueAt      time.Time
	ReceivedAt time.Time
}

type reviewSkip struct {
	OrderNumber int    `json:"pedido"`
	FirstName   string `json:"nome"`
	Reason      string `json:"motivo"`
	// Later diz que o telefone entra numa rodada seguinte, quando o motivo passar.
	Later bool `json:"depois"`
}

type reviewPlan struct {
	Ready   []reviewCandidate
	Skipped []reviewSkip
	// Asked são os telefones que já receberam (ou cujo número não tem WhatsApp).
	Asked int
	// NotYet são os telefones com pedido a caminho ou entregue há menos de 2 dias.
	NotYet int
}

const (
	reasonBadPhone   = "telefone inválido no pedido"
	reasonLeft       = "pediu para sair das mensagens da loja"
	reasonRefund     = "tem pedido reembolsado ou cancelado depois de pago nos últimos 60 dias"
	reasonHuman      = "conversa do pós-venda com o Jairo (Humano)"
	reasonHandoff    = "conversa passada para o Jairo nos últimos 14 dias (reclamação, troca ou dúvida)"
	reasonRecent     = "conversa do pós-venda aberta ou nas últimas 24 horas"
	reasonNewerOrder = "pedido mais novo ainda não chegou"
	reasonClaimed    = "com o Atendente agora"
	reasonRevived    = "tem pedido pago depois de cancelado, passado para Pago no painel: sem mensagem automática"
)

func reviewPlanOf(all []orders.Order, convs []conversations.Conversation, asks map[string]postsale.ReviewAsk, left map[string]bool, now time.Time) reviewPlan {
	byPhone := map[string][]orders.Order{}
	var badPhone []orders.Order
	for _, o := range all {
		if _, err := consent.Key(o.Buyer.Phone); err != nil {
			if _, _, ok := postsale.ReviewDueAt(o); ok {
				badPhone = append(badPhone, o)
			}
			continue
		}
		key := whatsapp.PhoneKey(o.Buyer.Phone)
		byPhone[key] = append(byPhone[key], o)
	}
	convsByPhone := map[string][]conversations.Conversation{}
	for _, c := range convs {
		key := whatsapp.PhoneKey(c.Phone)
		convsByPhone[key] = append(convsByPhone[key], c)
	}

	var plan reviewPlan
	for _, o := range badPhone {
		_, received, _ := postsale.ReviewDueAt(o)
		if now.Sub(received) <= postsale.ReviewLookback && !received.After(now) {
			plan.Skipped = append(plan.Skipped, reviewSkip{OrderNumber: o.Number, FirstName: postsale.NiceFirstName(o.Buyer.Name), Reason: reasonBadPhone})
		}
	}
	keys := make([]string, 0, len(byPhone))
	for k := range byPhone {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, key := range keys {
		list := byPhone[key]
		var pick *reviewCandidate
		notYet := false
		for _, o := range list {
			due, received, ok := postsale.ReviewDueAt(o)
			if !ok || now.Sub(received) > postsale.ReviewLookback {
				continue
			}
			if due.After(now) {
				notYet = true
				continue
			}
			if pick == nil || received.After(pick.ReceivedAt) {
				pick = &reviewCandidate{Order: o, Key: key, DueAt: due, ReceivedAt: received}
			}
		}
		ask, asked := asks[key]
		if asked && ask.Final() {
			plan.Asked++
			continue
		}
		if pick == nil {
			if notYet {
				plan.NotYet++
			}
			continue
		}
		skip := func(reason string, later bool) {
			plan.Skipped = append(plan.Skipped, reviewSkip{OrderNumber: pick.Order.Number, FirstName: postsale.NiceFirstName(pick.Order.Buyer.Name), Reason: reason, Later: later})
		}
		if asked && ask.Busy(now) {
			if ask.Status == postsale.ReviewHeld {
				skip(fmt.Sprintf("o Atendente não mandou (%s): volta em %s", ask.Error, ask.HeldUntil.In(saoPaulo).Format("02/01 15:04")), true)
			} else {
				skip(reasonClaimed, true)
			}
			continue
		}
		if left[key] {
			skip(reasonLeft, false)
			continue
		}
		if reason, later := reviewBlockedBy(pick.Order, list, convsByPhone[key], now); reason != "" {
			skip(reason, later)
			continue
		}
		plan.Ready = append(plan.Ready, *pick)
	}
	sort.SliceStable(plan.Ready, func(i, j int) bool {
		return plan.Ready[i].ReceivedAt.After(plan.Ready[j].ReceivedAt)
	})
	sort.SliceStable(plan.Skipped, func(i, j int) bool {
		return plan.Skipped[i].OrderNumber > plan.Skipped[j].OrderNumber
	})
	return plan
}

// reviewBlockedBy diz por que o telefone não recebe o pedido de avaliação agora, e se
// ele volta numa rodada seguinte.
func reviewBlockedBy(pick orders.Order, phoneOrders []orders.Order, phoneConvs []conversations.Conversation, now time.Time) (string, bool) {
	for _, o := range phoneOrders {
		if now.Sub(o.CreatedAt) > postsale.ReviewLookback+postsale.ReviewAfterPosting {
			continue
		}
		if o.Status == orders.StatusRefunded || (o.Status == orders.StatusCancelled && !o.PaidAt.IsZero()) {
			return reasonRefund, false
		}
		if o.Revived != nil {
			return reasonRevived, false
		}
	}
	for _, c := range phoneConvs {
		if c.State == conversations.StateHuman {
			return reasonHuman, true
		}
		for _, m := range c.Messages {
			if m.Role == conversations.RoleSystem && strings.HasPrefix(m.Text, "IA passou para você") && now.Sub(m.At) < postsale.ReviewRecentHandoff {
				return reasonHandoff, true
			}
		}
	}
	for _, c := range phoneConvs {
		open := c.Unsent() || ((c.State == conversations.StateWait || c.State == conversations.StateActive) && now.Before(c.WindowEndsAt))
		if open || now.Sub(c.CreatedAt) < postsale.ReviewQuietAfterContact || now.Sub(c.LastInboundAt) < postsale.ReviewQuietAfterContact {
			return reasonRecent, true
		}
		for _, m := range c.Messages {
			if now.Sub(m.At) < postsale.ReviewQuietAfterContact {
				return reasonRecent, true
			}
		}
	}
	for _, o := range phoneOrders {
		if o.ID == pick.ID || !o.CreatedAt.After(pick.CreatedAt) {
			continue
		}
		switch o.Status {
		case orders.StatusPaid, orders.StatusOversold:
			return reasonNewerOrder, true
		case orders.StatusShipped:
			if due, _, ok := postsale.ReviewDueAt(o); ok && due.After(now) {
				return reasonNewerOrder, true
			}
		}
	}
	return "", false
}

func (s *Server) reviewPlanNow(now time.Time) (reviewPlan, error) {
	all, err := s.Checkout.Orders.List()
	if err != nil {
		return reviewPlan{}, err
	}
	convs, err := s.PostSale.Conversations.List()
	if err != nil {
		return reviewPlan{}, err
	}
	asks, err := s.PostSale.Reviews.List()
	if err != nil {
		return reviewPlan{}, err
	}
	left := map[string]bool{}
	if s.Consents != nil {
		if left, err = s.Consents.Left(); err != nil {
			return reviewPlan{}, err
		}
	}
	return reviewPlanOf(all, convs, asks, left, now), nil
}

func reviewOutboxID(c reviewCandidate) string {
	return "v." + c.Order.ID + "." + c.Key
}

func reviewItem(c reviewCandidate) outboxItem {
	return outboxItem{
		ID:          reviewOutboxID(c),
		Kind:        conversations.KindReview,
		OrderNumber: c.Order.Number,
		Phone:       whatsapp.BrazilE164(c.Order.Buyer.Phone),
		FirstName:   postsale.NiceFirstName(c.Order.Buyer.Name),
		Text:        postsale.ReviewText(c.Order.Buyer.Name),
	}
}

// reviewClaimMu impede duas rodadas simultâneas de furar o intervalo entre envios.
var reviewClaimMu sync.Mutex

// claimReviews reserva até ReviewMaxPerRound pedidos de avaliação, os mais recentes
// primeiro. Só com ReviewsLive, das 9h às 21h, e com ReviewGap desde o último envio
// confirmado e nenhum outro com o Atendente.
func (s *Server) claimReviews(now time.Time) []outboxItem {
	if !s.PostSale.ReviewsLive || s.PostSale.Reviews == nil || postsale.Quiet(now, saoPaulo) || !postsale.ReviewHours(now, saoPaulo) {
		return nil
	}
	reviewClaimMu.Lock()
	defer reviewClaimMu.Unlock()
	asks, err := s.PostSale.Reviews.List()
	if err != nil {
		s.logPostSale("avaliação: %v", err)
		return nil
	}
	if !postsale.ReviewNextSlot(asks, now).IsZero() {
		return nil
	}
	plan, err := s.reviewPlanNow(now)
	if err != nil {
		s.logPostSale("avaliação: %v", err)
		return nil
	}
	var out []outboxItem
	for _, c := range plan.Ready {
		if len(out) >= postsale.ReviewMaxPerRound {
			break
		}
		phone := whatsapp.BrazilE164(c.Order.Buyer.Phone)
		_, _, err := s.PostSale.Reviews.Update(c.Key, func(a *postsale.ReviewAsk) error {
			if a.Busy(now) {
				return postsale.ErrReviewTaken
			}
			a.Phone, a.OrderID, a.OrderNumber = phone, c.Order.ID, c.Order.Number
			a.Status, a.ClaimedAt, a.HeldUntil, a.Error = postsale.ReviewClaimed, now, time.Time{}, ""
			return nil
		})
		if err != nil {
			continue
		}
		out = append(out, reviewItem(c))
	}
	return out
}

func (s *Server) reviewDelivered(orderID, key string, now time.Time) error {
	if s.PostSale.Reviews == nil {
		return conversations.ErrNotFound
	}
	o, err := s.Checkout.Orders.Get(orderID)
	if err != nil {
		return conversations.ErrNotFound
	}
	if whatsapp.PhoneKey(o.Buyer.Phone) != key {
		return errClaimed
	}
	before, _, err := s.PostSale.Reviews.Update(key, func(a *postsale.ReviewAsk) error {
		if a.Status == postsale.ReviewSent {
			return nil
		}
		a.Phone, a.OrderID, a.OrderNumber = whatsapp.BrazilE164(o.Buyer.Phone), o.ID, o.Number
		a.Status, a.SentAt, a.Error = postsale.ReviewSent, now, ""
		return nil
	})
	if err != nil || before.Status == postsale.ReviewSent {
		return err
	}
	// A resposta do cliente cai no posvenda_conversas, como a de uma oferta.
	msg := conversations.NewMessage(conversations.RoleAssistant, postsale.ReviewText(o.Buyer.Name), conversations.MsgSent, now)
	msg.Kind = conversations.KindReview
	c, _, err := s.PostSale.Conversations.Create(func([]conversations.Conversation) (conversations.Conversation, bool) {
		return conversations.Conversation{
			Channel:      conversations.ChannelSite,
			Purpose:      conversations.PurposeReview,
			Phone:        whatsapp.BrazilE164(o.Buyer.Phone),
			Name:         o.Buyer.Name,
			OrderID:      o.ID,
			OrderNumber:  o.Number,
			Pickup:       o.Shipping.ServiceID < 0,
			Shipped:      true,
			State:        conversations.StateWait,
			Outcome:      "",
			SentAt:       now,
			WindowEndsAt: now.Add(postsale.ReviewReplyWindow),
			Messages:     []conversations.Message{msg},
		}, true
	})
	if err != nil {
		s.logPostSale("avaliação #%d enviada, mas a conversa não foi criada: %v", o.Number, err)
		return nil
	}
	if _, _, err := s.PostSale.Reviews.Update(key, func(a *postsale.ReviewAsk) error {
		a.ConversationID = c.ID
		return nil
	}); err != nil {
		s.logPostSale("avaliação #%d: %v", o.Number, err)
	}
	return nil
}

func (s *Server) reviewFailed(orderID, key, reason string, permanent bool, now time.Time) error {
	if s.PostSale.Reviews == nil {
		return conversations.ErrNotFound
	}
	_, after, err := s.PostSale.Reviews.Update(key, func(a *postsale.ReviewAsk) error {
		if a.OrderID != orderID || a.Final() {
			return errClaimed
		}
		a.Error = reason
		if permanent {
			a.Status = postsale.ReviewFailed
			return nil
		}
		a.Status, a.HeldUntil = postsale.ReviewHeld, now.Add(postsale.ReviewHold)
		return nil
	})
	if err != nil {
		return err
	}
	s.logPostSale("avaliação do pedido #%d não enviada (%s)", after.OrderNumber, after.Status)
	return nil
}

type reviewPreviewItem struct {
	OrderNumber int    `json:"pedido"`
	FirstName   string `json:"nome"`
	Phone       string `json:"telefone"`
	ReceivedAt  string `json:"recebeuEm"`
	DueAt       string `json:"podeIrDesde"`
	How         string `json:"como"`
	Text        string `json:"texto"`
}

type reviewPreview struct {
	Live      bool                `json:"ligado"`
	Link      string              `json:"link"`
	Ready     int                 `json:"prontos"`
	PerRound  int                 `json:"porRodada"`
	GapMin    int                 `json:"intervaloMinutos"`
	Hours     string              `json:"horario"`
	LastSent  *time.Time          `json:"ultimoEnvio,omitempty"`
	NextSlot  *time.Time          `json:"proximoEnvioPossivel,omitempty"`
	Asked     int                 `json:"jaPedidos"`
	NotYet    int                 `json:"aindaNoPrazo"`
	LeftOut   int                 `json:"deFora"`
	ByReason  map[string]int      `json:"motivos"`
	Items     []reviewPreviewItem `json:"lista"`
	Skipped   []reviewSkip        `json:"foraDaLista"`
	Generated time.Time           `json:"em"`
}

func maskPhone(phone string) string {
	if len(phone) <= 4 {
		return phone
	}
	return strings.Repeat("•", len(phone)-4) + phone[len(phone)-4:]
}

func reviewHow(o orders.Order, received time.Time) string {
	switch {
	case o.Shipping.ServiceID < 0:
		return "retirada"
	case !o.DeliveredAt.IsZero() && o.DeliveredAt.Equal(received):
		return "entregue (marcado no painel)"
	default:
		return "10 dias depois da postagem"
	}
}

// handleReviewPreview é a conferência: quem receberia o pedido de avaliação agora,
// com o texto final, e quem fica de fora e por quê. Não reserva nem manda nada.
func (s *Server) handleReviewPreview(w http.ResponseWriter, _ *http.Request) {
	if s.PostSale.Reviews == nil || s.PostSale.Conversations == nil {
		http.Error(w, "pós-venda desligado", http.StatusServiceUnavailable)
		return
	}
	now := s.psNow()
	plan, err := s.reviewPlanNow(now)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	out := reviewPreview{
		Live:      s.PostSale.ReviewsLive,
		Link:      postsale.ReviewLink,
		Ready:     len(plan.Ready),
		PerRound:  postsale.ReviewMaxPerRound,
		GapMin:    int(postsale.ReviewGap / time.Minute),
		Hours:     fmt.Sprintf("%02dh às %02dh", postsale.ReviewHoursStart, postsale.ReviewHoursEnd),
		Asked:     plan.Asked,
		NotYet:    plan.NotYet,
		LeftOut:   len(plan.Skipped),
		ByReason:  map[string]int{},
		Items:     []reviewPreviewItem{},
		Skipped:   plan.Skipped,
		Generated: now,
	}
	if asks, err := s.PostSale.Reviews.List(); err == nil {
		var last time.Time
		for _, a := range asks {
			if a.SentAt.After(last) {
				last = a.SentAt
			}
		}
		if !last.IsZero() {
			out.LastSent = &last
		}
		next := postsale.ReviewNextSlot(asks, now)
		if next.IsZero() {
			next = now
		}
		if !postsale.ReviewHours(next, saoPaulo) {
			l := next.In(saoPaulo)
			day := time.Date(l.Year(), l.Month(), l.Day(), postsale.ReviewHoursStart, 0, 0, 0, saoPaulo)
			if l.Hour() >= postsale.ReviewHoursEnd {
				day = day.AddDate(0, 0, 1)
			}
			next = day
		}
		if out.Live {
			out.NextSlot = &next
		}
	}
	if out.Skipped == nil {
		out.Skipped = []reviewSkip{}
	}
	for _, sk := range plan.Skipped {
		reason := sk.Reason
		if strings.HasPrefix(reason, "o Atendente não mandou") {
			reason = "o Atendente não mandou: volta depois"
		}
		out.ByReason[reason]++
	}
	for _, c := range plan.Ready {
		item := reviewItem(c)
		out.Items = append(out.Items, reviewPreviewItem{
			OrderNumber: c.Order.Number,
			FirstName:   item.FirstName,
			Phone:       maskPhone(item.Phone),
			ReceivedAt:  c.ReceivedAt.In(saoPaulo).Format("02/01/2006"),
			DueAt:       c.DueAt.In(saoPaulo).Format("02/01/2006 15:04"),
			How:         reviewHow(c.Order, c.ReceivedAt),
			Text:        item.Text,
		})
	}
	writeJSON(w, out)
}
