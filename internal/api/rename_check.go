package api

import (
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"time"

	"opdeals/internal/orders"
	"opdeals/internal/packs"
	"opdeals/internal/trades"
	"opdeals/internal/vitrine"
)

// G332: o nome, o número, a variante e a condição fazem parte do código do
// produto (trades.SKU). Trocar um deles muda o código, e o que guarda o código
// velho deixa de achar o lote. O PUT confere antes de gravar, toda vez:
//   - pedido e carrinho do site param a troca (409, nada salvo);
//   - kit, vínculo de embalagem, preço de ação, capa, pop-up e outros lotes do
//     código velho pedem confirmação: o painel reenvia com "confirmRename".
//
// A conferência só lê. Nada muda em pedido, kit, vínculo ou vitrine, e a troca
// confirmada grava igual a antes. Os textos são do painel; aqui vão os números.

// renameConfirmKey é o campo do corpo do PUT que confirma a troca com avisos.
// Sai do corpo antes do patch: não é campo do lote.
const renameConfirmKey = "confirmRename"

type renameOrder struct {
	ID     string `json:"id"`
	Number int    `json:"number"`
}

type renameBlocks struct {
	// Pending: pedido esperando pagamento com o código.
	Pending []renameOrder `json:"pending,omitempty"`
	// Paid: pedido pago e em aberto (pago ou no cofre).
	Paid []renameOrder `json:"paid,omitempty"`
	// NoStock: pedido pago que não baixou o estoque (sem estoque, ou baixa pendente).
	NoStock []renameOrder `json:"noStock,omitempty"`
	// Carts: outros pedidos que seguram o código agora (cartão recusado com
	// reserva, ou reserva pela embalagem). CartsUntil é a hora em que a última
	// vence; sem hora em algum, fica vazia.
	Carts      int        `json:"carts,omitempty"`
	CartsUntil *time.Time `json:"cartsUntil,omitempty"`
}

type renamePackParent struct {
	Units int    `json:"units"`
	Child string `json:"child"`
}

type renamePackChild struct {
	Parent  string `json:"parent"`
	PerUnit int    `json:"perUnit"`
	Units   int    `json:"units"`
}

type renamePrice struct {
	Action float64 `json:"action"`
	Panel  float64 `json:"panel"`
}

type renameOtherLots struct {
	Lots  int `json:"lots"`
	Units int `json:"units"`
}

type renameWarnings struct {
	Kits        []int             `json:"kits,omitempty"`
	PackParent  *renamePackParent `json:"packParent,omitempty"`
	PackChild   *renamePackChild  `json:"packChild,omitempty"`
	PriceAction *renamePrice      `json:"priceAction,omitempty"`
	Slides      []int             `json:"slides,omitempty"`
	Popup       bool              `json:"popup,omitempty"`
	OtherLots   *renameOtherLots  `json:"otherLots,omitempty"`
}

type renameCheck struct {
	RenameCheck bool           `json:"renameCheck"`
	OldSKU      string         `json:"oldSKU"`
	NewSKU      string         `json:"newSKU"`
	Blocks      renameBlocks   `json:"blocks"`
	Warnings    renameWarnings `json:"warnings"`
}

func (c renameCheck) blocked() bool {
	b := c.Blocks
	return len(b.Pending) > 0 || len(b.Paid) > 0 || len(b.NoStock) > 0 || b.Carts > 0
}

func (c renameCheck) warned() bool {
	w := c.Warnings
	return len(w.Kits) > 0 || w.PackParent != nil || w.PackChild != nil || w.PriceAction != nil ||
		len(w.Slides) > 0 || w.Popup || w.OtherLots != nil
}

// takeRenameConfirm tira o campo de confirmação do corpo e diz se veio true.
func takeRenameConfirm(patch map[string]json.RawMessage) bool {
	raw, ok := patch[renameConfirmKey]
	if !ok {
		return false
	}
	delete(patch, renameConfirmKey)
	var yes bool
	return json.Unmarshal(raw, &yes) == nil && yes
}

// renameGuard confere a troca de código do lote id. Escreve o 409 e devolve
// false quando a troca não pode seguir agora. Lote que não existe, edição que
// não muda o código e corpo inválido seguem: o resto do PUT responde por eles.
func (s *Server) renameGuard(w http.ResponseWriter, gs *GameStack, id string, patch map[string]json.RawMessage, confirmed bool) bool {
	game, ledger, cur, found, err := s.findRenamed(gs, id)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return false
	}
	if !found {
		return true
	}
	next, err := patchTrade(cur, patch)
	if err != nil || trades.SKU(game, next) == trades.SKU(game, cur) {
		return true
	}
	check, err := s.renameCheckFor(game, ledger, cur, next, time.Now())
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return false
	}
	if check.blocked() || (check.warned() && !confirmed) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusConflict)
		_ = json.NewEncoder(w).Encode(check)
		return false
	}
	return true
}

// findRenamed acha o lote no estoque do jogo ou no dos acessórios, com o jogo
// que o código dele leva e o estoque inteiro onde está.
func (s *Server) findRenamed(gs *GameStack, id string) (string, []trades.Trade, trades.Trade, bool, error) {
	for _, l := range []struct {
		game  string
		store *trades.Store
	}{{gs.Game.ID, gs.Trades}, {accessoryGameID, s.accessories}} {
		if l.store == nil {
			continue
		}
		all, err := l.store.List()
		if err != nil {
			return "", nil, trades.Trade{}, false, err
		}
		for _, t := range all {
			if t.ID == id {
				return l.game, all, t, true, nil
			}
		}
	}
	return "", nil, trades.Trade{}, false, nil
}

func (s *Server) renameCheckFor(game string, ledger []trades.Trade, cur, next trades.Trade, now time.Time) (renameCheck, error) {
	old := trades.SKU(game, cur)
	check := renameCheck{RenameCheck: true, OldSKU: old, NewSKU: trades.SKU(game, next)}
	if err := s.renameBlocksFor(&check.Blocks, game, old, now); err != nil {
		return renameCheck{}, err
	}
	if err := s.renameWarningsFor(&check.Warnings, game, ledger, cur, old, check.NewSKU, now); err != nil {
		return renameCheck{}, err
	}
	return check, nil
}

func (s *Server) renameBlocksFor(b *renameBlocks, game, old string, now time.Time) error {
	if s.Checkout.Orders == nil {
		return nil
	}
	all, err := s.Checkout.Orders.List()
	if err != nil {
		return err
	}
	var until time.Time
	untilKnown := true
	for _, o := range all {
		direct := slices.ContainsFunc(o.Lines, func(l orders.Line) bool { return l.Game == game && l.StockKey() == old })
		ref := renameOrder{ID: o.ID, Number: o.Number}
		st := orders.EffectiveStatus(o, now)
		switch {
		case direct && (o.StockPending != nil || st == orders.StatusOversold):
			b.NoStock = append(b.NoStock, ref)
		case direct && st == orders.StatusPending:
			b.Pending = append(b.Pending, ref)
		case direct && (st == orders.StatusPaid || st == orders.StatusVault):
			b.Paid = append(b.Paid, ref)
		case o.Reserves(now):
			if !direct {
				// A reserva pela embalagem ou pelo kit segura o código também.
				claims, err := s.packClaims(orders.ReservedBy([]orders.Order{o}, now))
				if err != nil {
					return err
				}
				if claims[old] <= 0 {
					continue
				}
			}
			b.Carts++
			if o.ExpiresAt.IsZero() {
				untilKnown = false
			} else if o.ExpiresAt.After(until) {
				until = o.ExpiresAt
			}
		}
	}
	if b.Carts > 0 && untilKnown {
		b.CartsUntil = &until
	}
	return nil
}

func (s *Server) renameWarningsFor(wr *renameWarnings, game string, ledger []trades.Trade, cur trades.Trade, old, newSKU string, now time.Time) error {
	holding := cur.Status == "holding"
	otherReal := 0 // outros lotes do código velho, de qualquer status
	for _, t := range ledger {
		if t.ID == cur.ID || packs.IsVirtual(t.ID) || trades.SKU(game, t) != old {
			continue
		}
		otherReal++
		if t.Status == "holding" && t.Qty > 0 {
			if wr.OtherLots == nil {
				wr.OtherLots = &renameOtherLots{}
			}
			wr.OtherLots.Lots++
			wr.OtherLots.Units += t.Qty
		}
	}
	// Com outro lote em estoque, o código velho segue no site: kit, capa,
	// pop-up e preço de ação continuam, e a linha dos outros lotes conta o que
	// acontece (G1132). O vínculo do lado pai avisa mesmo assim: o conteúdo
	// virtual sai lote a lote (packs.Expand), e o deste lote some do site.
	alone := wr.OtherLots == nil
	if holding && alone {
		if err := s.renameKits(wr, old); err != nil {
			return err
		}
		if err := s.renameVitrine(wr, old); err != nil {
			return err
		}
	}
	if holding && alone && cur.Listed && cur.AskBRL > 0 {
		if a, ok := activePriceAction(old, priceActionNow()); ok {
			if _, still := activePriceAction(newSKU, priceActionNow()); !still {
				wr.PriceAction = &renamePrice{Action: a.Pix, Panel: cur.AskBRL}
			}
		}
	}
	links, err := s.packLinks()
	if err != nil {
		return err
	}
	if l, ok := packs.ByParent(links, game, old); ok && holding {
		if child, ok := packs.Template(game, ledger, l.ChildSKU); ok {
			wr.PackParent = &renamePackParent{Units: max(cur.Qty, 1) * l.Units, Child: child.Name}
		}
	}
	// O conteúdo virtual usa qualquer lote real do código como modelo: só some
	// quando este era o único.
	if l, ok := packs.ByChild(links, game, old); ok && otherReal == 0 {
		units := 0
		for _, p := range ledger {
			if p.Status == "holding" && !packs.IsVirtual(p.ID) && trades.SKU(game, p) == l.ParentSKU {
				units += max(p.Qty, 1) * l.Units
			}
		}
		if parent, ok := packs.Template(game, ledger, l.ParentSKU); ok && units > 0 {
			wr.PackChild = &renamePackChild{Parent: parent.Name, PerUnit: l.Units, Units: units}
		}
	}
	return nil
}

// renameKits lista as unidades dos kits no ar com o código como base. O kit
// fora do ar não está no site, então não sai dele.
func (s *Server) renameKits(wr *renameWarnings, old string) error {
	if s.Kits == nil {
		return nil
	}
	all, err := s.Kits.List()
	if err != nil {
		return err
	}
	for _, k := range all {
		if k.BaseSKU == old && k.Listed && !slices.Contains(wr.Kits, k.Units) {
			wr.Kits = append(wr.Kits, k.Units)
		}
	}
	slices.Sort(wr.Kits)
	return nil
}

// renameVitrine acha os slides de produto e os pop-ups ligados com o código,
// ou com um kit dele. Slide conta pela posição na lista, a partir de 1.
func (s *Server) renameVitrine(wr *renameWarnings, old string) error {
	if s.Vitrine == nil {
		return nil
	}
	c, err := s.Vitrine.Get()
	if err != nil {
		return err
	}
	names := func(sku string) bool { return sku == old || strings.HasPrefix(sku, old+"#x") }
	for i, sl := range c.HeroSlides {
		if sl.Enabled && sl.Kind == vitrine.SlideProduct && names(sl.SKU) {
			wr.Slides = append(wr.Slides, i+1)
		}
	}
	for _, p := range c.Popups {
		if p.Enabled && names(p.SKU) {
			wr.Popup = true
		}
	}
	return nil
}
