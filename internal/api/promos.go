package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"opdeals/internal/orders"
	"opdeals/internal/promos"
	"opdeals/internal/trades"
)

const (
	promoUnknown    = "Cupom não encontrado"
	promoNotFirst   = "Esse cupom vale só na primeira compra"
	promoNoStacking = "Esse cupom não acumula com cupons de indicação"
	promoInactive   = "Esse cupom não está ativo"
	promoNotYet     = "Esse cupom ainda não começou a valer"
	promoExpired    = "Esse cupom expirou"
	promoExhausted  = "Esse cupom esgotou"
	// G1440: o mesmo código vale uma vez por pessoa (CPF) e por conta.
	promoUsedByBuyer = "Cupom já usado neste CPF"
	// Texto do Designer (design.md, Lote 177).
	promoOnlyNew = "Esse cupom vale só para as novidades, e o carrinho não tem nenhuma"
	// Rótulos de recusa que não vêm de promoRejection (orders.go e coupons.go).
	couponsUnavailable = "cupons indisponíveis no momento"
	couponsCoverAll    = "o desconto não pode cobrir o pedido inteiro"
)

// couponRefusal é a recusa de um cupom (G1176). reason é o rótulo da medição
// (coupon_error no site), igual letra por letra ao texto de antes, para não quebrar
// a série. message é o texto da tela (design.md, 10ª volta). Regra e valor não mudam.
type couponRefusal struct {
	reason  string
	message string
}

func (c couponRefusal) body() map[string]any {
	return map[string]any{"error": "coupon_invalid", "reason": c.reason, "message": c.message}
}

var (
	refusalUnknown     = couponRefusal{promoUnknown, "Não achamos esse cupom. Confira o código e digite de novo."}
	refusalNotFirst    = couponRefusal{promoNotFirst, "Esse cupom vale só na primeira compra. Siga sem ele ou use outro."}
	refusalNoStacking  = couponRefusal{promoNoStacking, "Esse cupom não junta com cupom de indicação. Use só um dos dois."}
	refusalInactive    = couponRefusal{promoInactive, "Esse cupom não está valendo agora. Siga sem ele ou use outro."}
	refusalNotYet      = couponRefusal{promoNotYet, "Esse cupom ainda não começou a valer. Siga sem ele ou use outro."}
	refusalExpired     = couponRefusal{promoExpired, "Esse cupom já venceu. Siga sem ele ou use outro."}
	refusalExhausted   = couponRefusal{promoExhausted, "Esse cupom já acabou. Siga sem ele ou use outro."}
	refusalUsedByBuyer = couponRefusal{promoUsedByBuyer, "Este cupom já foi usado com este CPF. Ele vale uma vez por pessoa."}
	refusalOnlyNew     = couponRefusal{promoOnlyNew, "Esse cupom vale só para as novidades, e o carrinho não tem nenhuma. Siga sem ele ou adicione uma novidade."}
	refusalUnavailable = couponRefusal{couponsUnavailable, "Não conseguimos usar seus cupons agora. Nada foi cobrado. Tente de novo em instantes ou siga sem eles."}
	refusalCoverAll    = couponRefusal{couponsCoverAll, "O desconto dos cupons cobre o pedido inteiro, e o site não fecha pedido de R$ 0. Nada foi cobrado. Use menos cupons ou adicione itens."}
)

func refusalMinItems(minCents int64) couponRefusal {
	v := brlText(minCents)
	return couponRefusal{
		reason:  fmt.Sprintf("Esse cupom vale para pedidos a partir de R$ %s", v),
		message: fmt.Sprintf("Esse cupom vale a partir de R$ %s em produtos. Adicione itens ou siga sem ele.", v),
	}
}

func normalizePromoCode(code string) string {
	return promos.NormalizeCode(code)
}

func (s *Server) lookupPromo(code string) (promos.Promo, bool) {
	if s.Checkout.Promos == nil {
		return promos.Promo{}, false
	}
	p, err := s.Checkout.Promos.Get(code)
	if err != nil {
		return promos.Promo{}, false
	}
	return p, true
}

// skuFirstDelivered guarda a primeira entrega de cada SKU, em qualquer lote,
// vendido ou não (lote 177). Lote entregue sem deliveredAt (de antes do campo)
// conta como entrega antiga: o SKU fica com a data zero. SKU sem lote entregue
// não entra no mapa. Nos dois casos ele não é novidade. Booster de caixa
// fechada vale a entrega da caixa.
func (s *Server) skuFirstDelivered() (map[string]time.Time, error) {
	out := make(map[string]time.Time)
	add := func(key string, t trades.Trade) {
		if !t.Delivered {
			return
		}
		cur, seen := out[key]
		switch {
		case seen && cur.IsZero():
		case t.DeliveredAt.IsZero():
			out[key] = time.Time{}
		case !seen || t.DeliveredAt.Before(cur):
			out[key] = t.DeliveredAt
		}
	}
	for _, id := range s.orderedGameIDs() {
		gs := s.games[id]
		if gs.Trades == nil {
			continue
		}
		all, err := gs.Trades.List()
		if err != nil {
			return nil, err
		}
		byID := make(map[string]trades.Trade, len(all))
		for _, t := range all {
			byID[t.ID] = t
			add(trades.SKU(gs.Game.ID, t), t)
		}
		stock, origins, err := s.expandStock(gs.Game.ID, all)
		if err != nil {
			return nil, err
		}
		for _, v := range stock {
			if o, ok := origins[v.ID]; ok {
				add(trades.SKU(gs.Game.ID, v), byID[o.ParentID])
			}
		}
	}
	if s.accessories != nil {
		all, err := s.accessories.List()
		if err != nil {
			return nil, err
		}
		for _, t := range all {
			add(trades.SKU(accessoryGameID, t), t)
		}
	}
	return out, nil
}

// promoEligible devolve, na ordem dada e sem repetir, os SKUs que ganham o cupom
// em now. Sem novidadesHoras, todos ganham. Com ele, só as novidades: SKU
// desconhecido não ganha, e kit ganha quando o produto base é novidade.
func (s *Server) promoEligible(p promos.Promo, skus []string, now time.Time) ([]string, error) {
	out := make([]string, 0, len(skus))
	var first map[string]time.Time
	base := map[string]string{}
	if p.NovidadesHoras > 0 {
		var err error
		if first, err = s.skuFirstDelivered(); err != nil {
			return nil, err
		}
		listed, err := s.listedKits()
		if err != nil {
			return nil, err
		}
		for _, k := range listed {
			base[k.SKU()] = k.BaseSKU
		}
	}
	for _, sku := range skus {
		if sku == "" || slices.Contains(out, sku) {
			continue
		}
		key := sku
		if b, ok := base[sku]; ok {
			key = b
		}
		if p.Novidade(first[key], now) {
			out = append(out, sku)
		}
	}
	return out, nil
}

func lineSKUs(lines []orders.Line) []string {
	out := make([]string, 0, len(lines))
	for _, l := range lines {
		out = append(out, l.SKU)
	}
	return out
}

// eligibleCents soma só as linhas que ganham o cupom.
func eligibleCents(lines []orders.Line, skus []string) int64 {
	var sum int64
	for _, l := range lines {
		if slices.Contains(skus, l.SKU) {
			sum += lineCents(l)
		}
	}
	return sum
}

// sameSKUSet diz se os dois conjuntos de SKUs são iguais, sem olhar a ordem.
func sameSKUSet(a, b []string) bool {
	x := slices.Clone(a)
	y := slices.Clone(b)
	slices.Sort(x)
	slices.Sort(y)
	return slices.Equal(slices.Compact(x), slices.Compact(y))
}

func countsAsPurchase(o orders.Order, now time.Time) bool {
	switch orders.EffectiveStatus(o, now) {
	case orders.StatusPending, orders.StatusPaid, orders.StatusShipped, orders.StatusDelivered, orders.StatusRefunded, orders.StatusVault:
		return true
	}
	return false
}

func hasPurchase(existing []orders.Order, userID, cpf string, now time.Time) bool {
	for _, o := range existing {
		if !countsAsPurchase(o, now) {
			continue
		}
		if samePromoBuyer(o, userID, cpf) {
			return true
		}
	}
	return false
}

// samePromoBuyer diz se o pedido é da mesma conta ou do mesmo CPF. Conta vazia não
// compara (G1440): sem isso, todo pedido de visitante seria "da mesma pessoa".
func samePromoBuyer(o orders.Order, userID, cpf string) bool {
	return (userID != "" && o.CollectaUserID == userID) || (cpf != "" && o.Buyer.CPF == cpf)
}

// oncePerBuyerCodes são os códigos que valem 1 vez por CPF e 1 por conta (CEO, G1440).
var oncePerBuyerCodes = map[string]bool{"ANONOVO10": true, "BEMVINDO": true}

// buyerUsedPromo diz se a conta ou o CPF já tem pedido que conta com este código.
func buyerUsedPromo(existing []orders.Order, code, userID, cpf string, now time.Time) bool {
	for _, o := range existing {
		if o.Promo != nil && o.Promo.Code == code && countsAsPurchase(o, now) && samePromoBuyer(o, userID, cpf) {
			return true
		}
	}
	return false
}

func promoUses(existing []orders.Order, code string, now time.Time) int {
	n := 0
	for _, o := range existing {
		if o.Promo != nil && o.Promo.Code == code && countsAsPurchase(o, now) {
			n++
		}
	}
	return n
}

func promoRejection(p promos.Promo, existing []orders.Order, userID, cpf string, itemsCents int64, now time.Time) (couponRefusal, bool) {
	if !p.Active {
		return refusalInactive, true
	}
	today := now.In(saoPaulo).Format("2006-01-02")
	if p.ValidFrom != "" && today < p.ValidFrom {
		return refusalNotYet, true
	}
	if p.ValidUntil != "" && today > p.ValidUntil {
		return refusalExpired, true
	}
	if p.MaxUses > 0 && promoUses(existing, p.Code, now) >= p.MaxUses {
		return refusalExhausted, true
	}
	if itemsCents >= 0 && p.MinItemsCents > 0 && itemsCents < p.MinItemsCents {
		return refusalMinItems(p.MinItemsCents), true
	}
	if p.FirstOrderOnly && hasPurchase(existing, userID, cpf, now) {
		return refusalNotFirst, true
	}
	// G1440: depois da primeira compra, para o BEMVINDO manter o motivo de antes.
	// Só nos códigos que o CEO escolheu; os outros ficam com a regra de antes.
	if oncePerBuyerCodes[p.Code] && buyerUsedPromo(existing, p.Code, userID, cpf, now) {
		return refusalUsedByBuyer, true
	}
	return couponRefusal{}, false
}

func brlText(c int64) string {
	return strings.Replace(fmt.Sprintf("%.2f", brl(c)), ".", ",", 1)
}

// promoCheckError é a falha do servidor ao conferir o código (G1187): o erro vai ao
// log do checkout e o corpo diz só erro_interno, em JSON, como no pedido
// (internalOrderError). Antes saía o texto do sistema em texto puro.
func (s *Server) promoCheckError(w http.ResponseWriter, step string, err error) {
	s.logCheckout("conferir código, %s: %v", step, err)
	writeError(w, http.StatusInternalServerError, map[string]any{"error": errInternal})
}

func (s *Server) handlePromoCheck(w http.ResponseWriter, r *http.Request) {
	if !s.requireStorefront(w, r) {
		return
	}
	var in struct {
		Code           string `json:"code"`
		CollectaUserID string `json:"collectaUserId"`
		// CPF é opcional (G1440). Sem ele, a conferência pula só o limite por CPF;
		// o pedido confere de novo com o CPF do comprador.
		CPF string `json:"cpf"`
		// Lines são as linhas do carrinho, para o site saber quais ganham o cupom.
		Lines []struct {
			SKU string `json:"sku"`
		} `json:"lines"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}
	userID := strings.TrimSpace(in.CollectaUserID)
	cpf := digits(in.CPF)
	if cpf != "" && !validCPF(cpf) {
		writeError(w, http.StatusBadRequest, map[string]any{"error": "cpf inválido"})
		return
	}
	p, ok := s.lookupPromo(in.Code)
	if !ok {
		writeError(w, http.StatusConflict, refusalUnknown.body())
		return
	}
	all, err := s.Checkout.Orders.List()
	if err != nil {
		s.promoCheckError(w, "pedidos", err)
		return
	}
	now := time.Now()
	if ref, refused := promoRejection(p, withoutOwnAttempts(all, userID, cpf, now), userID, cpf, -1, now); refused {
		writeError(w, http.StatusConflict, ref.body())
		return
	}
	skus := make([]string, 0, len(in.Lines))
	for _, l := range in.Lines {
		skus = append(skus, strings.TrimSpace(l.SKU))
	}
	eligible, err := s.promoEligible(p, skus, time.Now())
	if err != nil {
		s.promoCheckError(w, "novidades", err)
		return
	}
	if p.NovidadesHoras > 0 && len(skus) > 0 && len(eligible) == 0 {
		writeError(w, http.StatusConflict, refusalOnlyNew.body())
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, map[string]any{
		"code":           p.Code,
		"kind":           p.Kind,
		"percentBps":     p.PercentBps,
		"valueCents":     p.ValueCents,
		"minItemsCents":  p.MinItemsCents,
		"novidadesHoras": p.NovidadesHoras,
		"eligibleSkus":   eligible,
	})
}

// withoutOwnAttempts tira da lista as tentativas abertas da mesma pessoa, que o
// pedido novo cancelaria (cancelPending em CreateBeside). Assim a conferência
// não recusa quem volta ao próprio Pix, e o pedido decide igual.
func withoutOwnAttempts(all []orders.Order, userID, cpf string, now time.Time) []orders.Order {
	out := make([]orders.Order, 0, len(all))
	for _, o := range all {
		st := orders.EffectiveStatus(o, now)
		open := (st == orders.StatusPending || st == orders.StatusFailed) && !o.MP.HasApproved() && !cardMayCharge(o.MP) && o.VaultShip == nil
		if open && samePromoBuyer(o, userID, cpf) {
			continue
		}
		out = append(out, o)
	}
	return out
}

type promoView struct {
	promos.Promo
	Uses        int     `json:"uses"`
	DiscountBRL float64 `json:"discountBRL"`
	RevenueBRL  float64 `json:"revenueBRL"`
}

func (s *Server) promoStore(w http.ResponseWriter, r *http.Request) (*promos.Store, bool) {
	if !s.requireAdmin(w, r) {
		return nil, false
	}
	if s.Checkout.Promos == nil {
		http.Error(w, "cupons indisponíveis", http.StatusServiceUnavailable)
		return nil, false
	}
	return s.Checkout.Promos, true
}

func (s *Server) promoOrders() ([]orders.Order, error) {
	if s.Checkout.Orders == nil {
		return nil, nil
	}
	return s.Checkout.Orders.List()
}

func (s *Server) handlePromosList(w http.ResponseWriter, r *http.Request) {
	st, ok := s.promoStore(w, r)
	if !ok {
		return
	}
	all, err := st.List()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	ords, err := s.promoOrders()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	now := time.Now()
	out := make([]promoView, 0, len(all))
	for _, p := range all {
		v := promoView{Promo: p}
		for _, o := range ords {
			if o.Promo == nil || o.Promo.Code != p.Code || !countsAsPurchase(o, now) {
				continue
			}
			v.Uses++
			v.DiscountBRL = round2(v.DiscountBRL + o.Promo.ValueBRL)
			v.RevenueBRL = round2(v.RevenueBRL + o.Totals.TotalBRL)
		}
		out = append(out, v)
	}
	writeJSON(w, map[string]any{"promos": out})
}

func writePromoErr(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, promos.ErrNotFound):
		http.Error(w, err.Error(), http.StatusNotFound)
	case errors.Is(err, promos.ErrDuplicate):
		http.Error(w, err.Error(), http.StatusConflict)
	case errors.Is(err, promos.ErrInvalid):
		msg := err.Error()
		if i := strings.LastIndex(msg, "\n"); i >= 0 {
			msg = msg[i+1:]
		}
		http.Error(w, msg, http.StatusBadRequest)
	default:
		http.Error(w, err.Error(), http.StatusInternalServerError)
	}
}

func (s *Server) handlePromosCreate(w http.ResponseWriter, r *http.Request) {
	st, ok := s.promoStore(w, r)
	if !ok {
		return
	}
	var in promos.Promo
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	p, err := st.Add(in)
	if err != nil {
		writePromoErr(w, err)
		return
	}
	writeJSON(w, p)
}

func (s *Server) handlePromosUpdate(w http.ResponseWriter, r *http.Request) {
	st, ok := s.promoStore(w, r)
	if !ok {
		return
	}
	var fields map[string]json.RawMessage
	if err := json.NewDecoder(r.Body).Decode(&fields); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	raw, err := json.Marshal(fields)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	var probe promos.Promo
	if err := json.Unmarshal(raw, &probe); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	var patchErr error
	p, err := st.Update(r.PathValue("code"), func(p *promos.Promo) {
		base, err := json.Marshal(p)
		if err != nil {
			patchErr = err
			return
		}
		var merged map[string]json.RawMessage
		if err := json.Unmarshal(base, &merged); err != nil {
			patchErr = err
			return
		}
		for k, v := range fields {
			merged[k] = v
		}
		body, err := json.Marshal(merged)
		if err != nil {
			patchErr = err
			return
		}
		var next promos.Promo
		if err := json.Unmarshal(body, &next); err != nil {
			patchErr = err
			return
		}
		*p = next
	})
	if patchErr != nil {
		http.Error(w, patchErr.Error(), http.StatusBadRequest)
		return
	}
	if err != nil {
		writePromoErr(w, err)
		return
	}
	writeJSON(w, p)
}

func (s *Server) handlePromosDelete(w http.ResponseWriter, r *http.Request) {
	st, ok := s.promoStore(w, r)
	if !ok {
		return
	}
	code := normalizePromoCode(r.PathValue("code"))
	ords, err := s.promoOrders()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	for _, o := range ords {
		if o.Promo != nil && o.Promo.Code == code {
			http.Error(w, "esse cupom já foi usado em pedidos: desative em vez de excluir", http.StatusConflict)
			return
		}
	}
	if err := st.Delete(code); err != nil {
		writePromoErr(w, err)
		return
	}
	writeJSON(w, map[string]bool{"ok": true})
}
