package api

import (
	"context"
	"errors"
	"net/http"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"

	"opdeals/internal/orders"
	"opdeals/internal/postsale"
	"opdeals/internal/whatsapp"
)

// Recuperação de pedido do site que não foi pago (Pix expirado ou pagamento
// recusado): uma mensagem só, com o texto que o Jairo aprovou, mandada pelo
// Atendente no WhatsApp. Fica desligada até RECUPERAR_PEDIDOS=1 e
// RECUPERAR_PEDIDOS_TEXTO preenchido; desligada, a lista vem vazia e nada é
// marcado como enviado.
//
// Lembrete do Pix ainda válido (pedido do Jairo de 30/11/2026): mesmo mecanismo,
// com texto próprio em RECUPERAR_PEDIDOS_TEXTO_PIX; sem esse texto fica desligado.
// A lista mostra o pedido sem a mensagem: ela só sai na conferência logo antes do
// envio (handleRecoveryCheck), que pergunta ao Mercado Pago se o Pix já foi pago.
// Um Atendente antigo, que não conhece a conferência, pula pedido sem mensagem.
const (
	recoveryMinDelay   = 15 * time.Minute   // dá tempo de o cliente tentar de novo sozinho
	recoveryMaxAge     = 18 * time.Hour     // falha à noite ainda entra na manhã seguinte
	recoveryBuyerGap   = 7 * 24 * time.Hour // no máximo uma mensagem por cliente nesse prazo
	recoveryFirstHour  = 9                  // janela de envio, horário de Goiânia
	recoveryLastHour   = 21                 // até 20:59
	recoveryEnvFlag    = "RECUPERAR_PEDIDOS"
	recoveryEnvText    = "RECUPERAR_PEDIDOS_TEXTO"
	recoveryReasonPix  = "pix_expirado"
	recoveryReasonLate = "expirou_sem_pagamento"
	recoveryReasonFail = "pagamento_recusado"

	recoveryEnvPixText      = "RECUPERAR_PEDIDOS_TEXTO_PIX"
	recoveryReasonReminder  = "pix_pendente"
	reminderMinAge          = 15 * time.Minute // depois de criado
	reminderMinLeft         = 20 * time.Minute // que ainda faltam para vencer
	reminderCheckTimeout    = 10 * time.Second
	reminderMaxKnownCharges = 5 // cobranças já conhecidas que a conferência relê
)

type recoveryConfig struct {
	On      bool
	Text    string
	PixText string // vazio: lembrete do Pix válido desligado
}

func (c recoveryConfig) reminderOn() bool { return c.On && c.PixText != "" }

// multiline deixa o texto com quebras de linha simples, venha ele com Enter, com o
// Enter do Windows ou com \n escrito.
func multiline(s string) string {
	s = strings.NewReplacer("\r\n", "\n", "\r", "\n", `\n`, "\n").Replace(s)
	lines := strings.Split(s, "\n")
	for i := range lines {
		lines[i] = strings.TrimSpace(lines[i])
	}
	return strings.TrimSpace(strings.Join(lines, "\n"))
}

func recoveryFromEnv() recoveryConfig {
	text := strings.TrimSpace(os.Getenv(recoveryEnvText))
	return recoveryConfig{
		On: os.Getenv(recoveryEnvFlag) == "1" && text != "", Text: text,
		PixText: multiline(os.Getenv(recoveryEnvPixText)),
	}
}

type recoveryItem struct {
	Name string `json:"nome"`
	Qty  int    `json:"qtd"`
}

type recoveryOrder struct {
	ID        string         `json:"id"`
	Number    int            `json:"numero"`
	FirstName string         `json:"primeiroNome"`
	Phone     string         `json:"telefone"`
	Reason    string         `json:"motivo"`
	MPDetail  string         `json:"detalheMP,omitempty"`
	TotalBRL  float64        `json:"totalBRL"`
	Items     []recoveryItem `json:"itens"`
	Link      string         `json:"link"`
	FailedAt  time.Time      `json:"falhouEm,omitzero"`
	ExpiresAt time.Time      `json:"venceEm,omitzero"`
	Check     bool           `json:"conferir,omitempty"`
	Message   string         `json:"mensagem"`
}

type recoveryList struct {
	On         bool            `json:"ligado"`
	OutOfHours bool            `json:"foraDoHorario"`
	Orders     []recoveryOrder `json:"pedidos"`
}

// failedAt diz quando o pedido deixou de poder ser pago e por quê. ok=false
// quando o pedido não é candidato (pago, pendente, cancelado à mão, etc.).
//
// Cartão que ainda pode cobrar (envio do site em aberto ou pagamento em análise, também o da
// página do Mercado Pago) não é falha enquanto segura o item (G1305). Recusado, o pedido
// conta da hora da recusa; no teto da análise, conta do teto. Assim ele entra na
// recuperação normal sem perder a vez para o tempo que esperou.
func failedAt(o orders.Order, now time.Time) (time.Time, string, bool) {
	held := o.MP.MayCharge()
	if held && (o.ExpiresAt.IsZero() || o.CardHolds(now)) {
		return time.Time{}, "", false
	}
	switch orders.EffectiveStatus(o, now) {
	case orders.StatusExpired:
		at := o.ExpiresAt
		if held {
			at = o.ExpiresAt.Add(orders.CardReviewHold)
		}
		if isPixOrder(o) {
			return at, recoveryReasonPix, true
		}
		return at, recoveryReasonLate, true
	case orders.StatusFailed:
		if o.MP.Status == "approved" { // valor divergente: caso para o Jairo, não para mensagem
			return time.Time{}, "", false
		}
		at := o.UpdatedAt
		if cap := o.ExpiresAt.Add(orders.CardReviewHold); held && cap.After(at) {
			at = cap
		}
		return at, recoveryReasonFail, true
	}
	return time.Time{}, "", false
}

func isPixOrder(o orders.Order) bool {
	return o.PaymentMethod == orders.PaymentPix || o.MP.Method == "pix" || o.MP.Method == "bank_transfer"
}

// reminderDue diz se o pedido espera um Pix que ainda dá para pagar com folga.
// Pedido com item vendido no balcão (lote 151) não recebe lembrete, nem o que já foi pago e
// espera a baixa no estoque (G679).
func reminderDue(o orders.Order, now time.Time) bool {
	return o.CounterSoldAt.IsZero() && o.StockPending == nil && orders.EffectiveStatus(o, now) == orders.StatusPending && isPixOrder(o) && (o.MP.InitPoint != "" || o.MP.Pix != nil) &&
		now.Sub(o.CreatedAt) >= reminderMinAge && o.ExpiresAt.Sub(now) >= reminderMinLeft
}

func lastRecovery(o orders.Order) time.Time {
	if o.RecoveryClaimedAt.After(o.RecoveryNotifiedAt) {
		return o.RecoveryClaimedAt
	}
	return o.RecoveryNotifiedAt
}

func buyerKeys(b orders.Buyer) []string {
	var keys []string
	if p := whatsapp.PhoneKey(b.Phone); p != "" {
		keys = append(keys, "tel:"+p)
	}
	if e := strings.ToLower(strings.TrimSpace(b.Email)); e != "" {
		keys = append(keys, "mail:"+e)
	}
	return keys
}

// recoveryCandidates aplica as regras: 15 min a 18 h depois da falha, nenhuma
// mensagem antes para o pedido, nenhuma para o mesmo cliente em 7 dias, e
// nenhum pedido mais novo do cliente (ele já tentou de novo ou comprou). Um
// pedido por cliente, o mais recente. Com reminder, entra também o Pix ainda válido.
func recoveryCandidates(all []orders.Order, now time.Time, reminder bool) []orders.Order {
	notified := map[string]map[string]time.Time{} // cliente → pedido → mensagem
	newest := map[string]time.Time{}
	for _, o := range all {
		for _, k := range buyerKeys(o.Buyer) {
			if at := lastRecovery(o); !at.IsZero() {
				if notified[k] == nil {
					notified[k] = map[string]time.Time{}
				}
				notified[k][o.ID] = at
			}
			if o.CreatedAt.After(newest[k]) {
				newest[k] = o.CreatedAt
			}
		}
	}
	var out []orders.Order
	taken := map[string]bool{}
	sorted := append([]orders.Order(nil), all...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i].CreatedAt.After(sorted[j].CreatedAt) })
next:
	for _, o := range sorted {
		// Item vendido no balcão (lote 151): o pedido não é cobrado, nem pendente nem vencido.
		if !o.RecoveryNotifiedAt.IsZero() || !o.CounterSoldAt.IsZero() || len(o.Lines) == 0 || whatsapp.PhoneKey(o.Buyer.Phone) == "" {
			continue
		}
		if !(reminder && reminderDue(o, now)) {
			at, _, ok := failedAt(o, now)
			if !ok || !o.RecoveryClaimedAt.IsZero() {
				continue
			}
			if age := now.Sub(at); age < recoveryMinDelay || age > recoveryMaxAge {
				continue
			}
		}
		for _, k := range buyerKeys(o.Buyer) {
			if taken[k] || newest[k].After(o.CreatedAt) || messagedForAnother(notified[k], o.ID, now) {
				continue next
			}
		}
		for _, k := range buyerKeys(o.Buyer) {
			taken[k] = true
		}
		out = append(out, o)
	}
	return out
}

// messagedForAnother diz se o cliente recebeu mensagem de outro pedido no prazo. O
// próprio pedido não conta: lembrete liberado e sem entrega confirmada volta à lista
// para o Atendente confirmar, e quem já confirmou sai antes daqui.
func messagedForAnother(byOrder map[string]time.Time, id string, now time.Time) bool {
	for other, at := range byOrder {
		if other != id && now.Sub(at) < recoveryBuyerGap {
			return true
		}
	}
	return false
}

func inRecoveryHours(now time.Time) bool {
	h := now.In(saoPaulo).Hour()
	return h >= recoveryFirstHour && h < recoveryLastHour
}

func renderRecovery(text, firstName, link string, number int) string {
	r := strings.NewReplacer("{nome}", firstName, "{link}", link, "{numero}", strconv.Itoa(number))
	return r.Replace(text)
}

func (s *Server) handleRecoveryList(w http.ResponseWriter, r *http.Request) {
	cfg := recoveryFromEnv()
	now := s.psNow()
	out := recoveryList{On: cfg.On, Orders: []recoveryOrder{}}
	if !cfg.On {
		writeJSON(w, out)
		return
	}
	if !inRecoveryHours(now) {
		out.OutOfHours = true
		writeJSON(w, out)
		return
	}
	all, err := s.Checkout.Orders.List()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	site := strings.TrimRight(s.Checkout.SiteURL, "/")
	for _, o := range recoveryCandidates(all, now, cfg.reminderOn()) {
		at, reason, ok := failedAt(o, now)
		first := postsale.FirstName(o.Buyer.Name)
		link := site + "/pedido/" + o.ID
		items := make([]recoveryItem, 0, len(o.Lines))
		for _, l := range o.Lines {
			items = append(items, recoveryItem{Name: l.Name, Qty: l.Qty})
		}
		item := recoveryOrder{
			ID: o.ID, Number: o.Number, FirstName: first, Phone: whatsapp.BrazilE164(o.Buyer.Phone),
			Reason: reason, MPDetail: o.MP.StatusDetail, TotalBRL: o.Totals.TotalBRL, Items: items,
			Link: link, FailedAt: at,
		}
		if ok {
			item.Message = renderRecovery(cfg.Text, first, link, o.Number)
		} else {
			item.Reason, item.ExpiresAt, item.Check = recoveryReasonReminder, o.ExpiresAt, true
		}
		out.Orders = append(out.Orders, item)
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, out)
}

var errRecoveryAlreadySent = errors.New("mensagem de recuperação já enviada para este pedido")

func (s *Server) handleRecoverySent(w http.ResponseWriter, r *http.Request) {
	if !recoveryFromEnv().On {
		http.Error(w, "recuperação de pedidos desligada", http.StatusForbidden)
		return
	}
	now := s.psNow()
	o, err := s.Checkout.Orders.Transact(r.PathValue("id"), func(o *orders.Order) error {
		if !o.RecoveryNotifiedAt.IsZero() {
			return errRecoveryAlreadySent
		}
		o.RecoveryNotifiedAt = now
		return nil
	})
	switch {
	case errors.Is(err, orders.ErrNotFound):
		http.Error(w, "not found", http.StatusNotFound)
		return
	case errors.Is(err, errRecoveryAlreadySent):
		http.Error(w, err.Error(), http.StatusConflict)
		return
	case err != nil:
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	s.logCheckout("recuperação: mensagem do pedido #%d marcada como enviada", o.Number)
	writeJSON(w, map[string]any{"ok": true, "numero": o.Number, "enviadoEm": o.RecoveryNotifiedAt})
}

type recoveryCheck struct {
	Send    bool   `json:"enviar"`
	Why     string `json:"motivo,omitempty"`
	Message string `json:"mensagem,omitempty"`
}

var errReminderGone = errors.New("o pedido mudou: não envie e siga para o próximo")

// handleRecoveryCheck é a conferência logo antes de mandar o lembrete do Pix ainda
// válido: relê o pedido, pergunta ao Mercado Pago se já há pagamento e, se puder
// enviar, marca RecoveryClaimedAt e devolve a mensagem. Na dúvida, não libera.
func (s *Server) handleRecoveryCheck(w http.ResponseWriter, r *http.Request) {
	cfg := recoveryFromEnv()
	if !cfg.reminderOn() {
		http.Error(w, "lembrete do Pix desligado", http.StatusForbidden)
		return
	}
	id := r.PathValue("id")
	o, err := s.Checkout.Orders.Get(id)
	if errors.Is(err, orders.ErrNotFound) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	if !inRecoveryHours(s.psNow()) {
		writeJSON(w, recoveryCheck{Why: "fora do horário (9h às 21h): não envie"})
		return
	}
	if !reminderDue(o, s.psNow()) {
		writeJSON(w, recoveryCheck{Why: errReminderGone.Error()})
		return
	}
	if why := s.reminderPayment(r.Context(), o); why != "" {
		s.logCheckout("lembrete do Pix do pedido #%d não liberado: %s", o.Number, why)
		writeJSON(w, recoveryCheck{Why: why})
		return
	}
	// As regras de cliente (7 dias, pedido mais novo) precisam da lista inteira, lida
	// depois da consulta; a situação do pedido é relida de novo dentro da trava.
	all, err := s.Checkout.Orders.List()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	now := s.psNow()
	if !containsOrder(recoveryCandidates(all, now, true), id) {
		writeJSON(w, recoveryCheck{Why: errReminderGone.Error()})
		return
	}
	o, err = s.Checkout.Orders.Transact(id, func(o *orders.Order) error {
		if !o.RecoveryNotifiedAt.IsZero() || !reminderDue(*o, now) {
			return errReminderGone
		}
		if o.RecoveryClaimedAt.IsZero() {
			o.RecoveryClaimedAt = now
		}
		return nil
	})
	switch {
	case errors.Is(err, errReminderGone):
		writeJSON(w, recoveryCheck{Why: err.Error()})
		return
	case err != nil:
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	link := strings.TrimRight(s.Checkout.SiteURL, "/") + "/pedido/" + o.ID
	s.logCheckout("lembrete do Pix do pedido #%d liberado para envio", o.Number)
	writeJSON(w, recoveryCheck{Send: true, Message: renderRecovery(cfg.PixText, postsale.FirstName(o.Buyer.Name), link, o.Number)})
}

func containsOrder(list []orders.Order, id string) bool {
	for _, o := range list {
		if o.ID == id {
			return true
		}
	}
	return false
}

// reminderPayment devolve por que não lembrar, ou vazio quando o Mercado Pago diz
// que ninguém pagou. Relê cada cobrança conhecida do pedido (situação na hora) e
// busca pela referência (cobrança cujo aviso ainda não chegou). Só leitura. Erro na
// consulta também não libera.
func (s *Server) reminderPayment(ctx context.Context, o orders.Order) string {
	const unknown = "não deu para conferir o pagamento agora: não envie, a próxima rodada tenta de novo"
	if s.Checkout.Gateway == nil {
		return unknown
	}
	ctx, cancel := context.WithTimeout(ctx, reminderCheckTimeout)
	defer cancel()
	found, err := s.Checkout.Gateway.PaymentsByReference(ctx, o.ID)
	if err != nil {
		return unknown
	}
	statuses := make([]string, 0, len(found)+1)
	known := map[int64]bool{}
	if o.MP.PaymentID != 0 {
		known[o.MP.PaymentID] = true
	}
	for _, p := range found {
		statuses = append(statuses, p.Status)
		known[p.ID] = true
	}
	for _, a := range o.MP.Attempts {
		known[a.PaymentID] = true
	}
	if len(known) > reminderMaxKnownCharges {
		return "pedido com muitas cobranças: não envie"
	}
	for pid := range known {
		pay, err := s.Checkout.Gateway.GetPayment(ctx, pid)
		if err != nil {
			return unknown
		}
		if pay.ExternalReference == o.ID {
			statuses = append(statuses, pay.Status)
		}
	}
	for _, st := range statuses {
		// pending é o Pix gerado e não pago; recusa e cancelamento não são pagamento.
		// Qualquer outra coisa (aprovado, em análise, estorno, desconhecido) não libera.
		switch st {
		case "pending", "rejected", "cancelled":
		default:
			return "o Mercado Pago já tem um pagamento deste pedido: não envie"
		}
	}
	return ""
}
