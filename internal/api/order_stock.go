package api

import (
	"fmt"
	"strings"
	"time"

	"opdeals/internal/orders"
	"opdeals/internal/packs"
	"opdeals/internal/trades"
)

func needsStock(from, to orders.Status) bool {
	if from != orders.StatusOversold && from != orders.StatusRefunded {
		return false
	}
	return to == orders.StatusPaid || to == orders.StatusShipped || to == orders.StatusDelivered || to == orders.StatusVault
}

func releasesStock(to orders.Status) bool {
	return to == orders.StatusRefunded || to == orders.StatusCancelled
}

const keptAfterShipping = "estoque não devolvido: pedido já enviado, use Devolver ao estoque quando o produto voltar"

func (s *Server) refundStock(o *orders.Order, from orders.Status, now time.Time) {
	if from != orders.StatusShipped && from != orders.StatusDelivered {
		s.returnStock(o, now)
		return
	}
	if o.HoldsStock() && !strings.Contains(o.Notes, keptAfterShipping) {
		o.Notes = appendNote(o.Notes, keptAfterShipping)
	}
}

type packOpening struct {
	game   string
	parent string
	units  int
	need   int
}

// planStock diz também se abriu embalagem: aí o estoque já mudou, mesmo que falte item.
// short é falta de estoque; err é leitura ou gravação que falhou e pode ser tentada de novo.
func (s *Server) planStock(o orders.Order) (plan [][]orders.Pick, opened bool, short string, err error) {
	plan, openings, short, err := s.planStockOnce(o)
	if err != nil || short != "" || len(openings) == 0 {
		return plan, false, short, err
	}
	for _, op := range openings {
		if short, err := s.openForOrder(op); err != nil || short != "" {
			return nil, true, short, err
		}
	}
	plan, openings, short, err = s.planStockOnce(o)
	if err == nil && short == "" && len(openings) > 0 {
		short = "estoque mudou durante a abertura da embalagem"
	}
	return plan, true, short, err
}

func (s *Server) openForOrder(op packOpening) (short string, err error) {
	st := s.ledgerForGame(op.game)
	all, err := st.List()
	if err != nil {
		return "", fmt.Errorf("abertura falhou: %w", err)
	}
	parent, ok := holdingByID(all, op.parent)
	if !ok {
		return "embalagem " + op.parent + " sumiu do estoque", nil
	}
	links, err := s.packLinks()
	if err != nil {
		return "", fmt.Errorf("abertura falhou: %w", err)
	}
	link, ok := packs.ByParent(links, op.game, trades.SKU(op.game, parent))
	if !ok {
		return "embalagem " + parent.Name + " sem vínculo", nil
	}
	template, ok := packs.Template(op.game, all, link.ChildSKU)
	if !ok {
		return "conteúdo de " + parent.Name + " sem registro", nil
	}
	qty := (op.need + link.Units - 1) / link.Units
	if _, err := s.openPack(op.game, st, parent, qty, link, template); err != nil {
		return "", fmt.Errorf("abertura de %s falhou: %w", parent.Name, err)
	}
	return "", nil
}

func (s *Server) planStockOnce(o orders.Order) ([][]orders.Pick, []packOpening, string, error) {
	plan := make([][]orders.Pick, len(o.Lines))
	taken := make(map[string]int)
	openings := make([]packOpening, 0)
	at := make(map[string]int)
	for i, l := range o.Lines {
		st := s.ledgerForGame(l.Game)
		if st == nil {
			return nil, nil, "ledger desconhecido para " + l.Game, nil
		}
		all, err := st.List()
		if err != nil {
			return nil, nil, "", err
		}
		covered, lost := soldFor(all, l.TradeIDs)
		if lost != "" {
			return nil, nil, fmt.Sprintf("venda %s de %s sumiu do estoque: confira antes de mudar o status", lost, l.Name), nil
		}
		missing := l.StockUnits() - l.Removed() - covered
		if missing <= 0 {
			continue
		}
		stock, origins, err := s.expandStock(l.Game, all)
		if err != nil {
			return nil, nil, "", err
		}
		picks, ok := orders.Allocate(withoutTaken(bySKU(stock, l.Game, l.StockKey()), taken), missing)
		if !ok {
			return nil, nil, fmt.Sprintf("sem estoque para %s x%d", l.Name, missing), nil
		}
		for _, p := range picks {
			taken[p.TradeID] += p.Qty
			origin, virtual := origins[p.TradeID]
			if !virtual {
				continue
			}
			n, seen := at[origin.ParentID]
			if !seen {
				n = len(openings)
				at[origin.ParentID] = n
				openings = append(openings, packOpening{game: l.Game, parent: origin.ParentID, units: origin.Units})
			}
			openings[n].need += p.Qty
		}
		plan[i] = picks
	}
	return plan, openings, "", nil
}

// takesReserved diz se vender o pedido agora tiraria unidades de reserved, a reserva dos
// outros compradores. Parte do mesmo plano da venda: só conta o que ainda falta baixar, e o
// kit fora do ar conta pelas unidades dele. Estoque que falta de qualquer jeito é com o settle.
func (s *Server) takesReserved(o orders.Order, reserved map[string]int) (bool, error) {
	plan, _, short, err := s.planStockOnce(o)
	if err != nil || short != "" {
		return false, err
	}
	claims, err := s.packClaims(reserved)
	if err != nil {
		return false, err
	}
	need := make(map[string]int)
	for i, picks := range plan {
		if len(picks) == 0 {
			continue
		}
		l := o.Lines[i]
		for _, p := range picks {
			need[l.StockKey()] += p.Qty
		}
		all, err := s.ledgerForGame(l.Game).List()
		if err != nil {
			return false, err
		}
		stock, _, err := s.expandStock(l.Game, all)
		if err != nil {
			return false, err
		}
		if orders.Available(bySKU(stock, l.Game, l.StockKey()))-claims[l.StockKey()] < need[l.StockKey()] {
			return true, nil
		}
	}
	return false, nil
}

func withoutTaken(ts []trades.Trade, taken map[string]int) []trades.Trade {
	out := make([]trades.Trade, 0, len(ts))
	for _, t := range ts {
		used := taken[t.ID]
		if used == 0 {
			out = append(out, t)
			continue
		}
		if t.Status != "holding" || t.Qty <= used {
			continue
		}
		t.Qty -= used
		out = append(out, t)
	}
	return out
}

func soldFor(all []trades.Trade, ids []string) (int, string) {
	qty := make(map[string]int, len(all))
	for _, t := range all {
		qty[t.ID] = t.Qty
	}
	covered := 0
	for _, id := range ids {
		q, ok := qty[id]
		if !ok {
			return 0, id
		}
		covered += q
	}
	return covered, ""
}

func siteBuyer(o *orders.Order) string {
	return fmt.Sprintf("%s — Site #%d", o.Buyer.Name, o.Number)
}

// adoptRecordedSales põe nas linhas do pedido as vendas que uma baixa anterior já
// gravou no estoque, mas que o pedido não guardou (o arquivo de pedidos falhou ao
// gravar depois da baixa). Assim o aviso repetido não vende as mesmas cartas de
// novo nem acusa falta de estoque com as cartas do próprio pedido.
func (s *Server) adoptRecordedSales(o *orders.Order) error {
	buyer := siteBuyer(o)
	claimed := make(map[string]bool)
	for _, l := range o.Lines {
		for _, id := range l.TradeIDs {
			claimed[id] = true
		}
		for _, id := range l.ReturnedTradeIDs {
			claimed[id] = true
		}
	}
	ledgers := make(map[string][]trades.Trade)
	for i := range o.Lines {
		l := &o.Lines[i]
		all, seen := ledgers[l.Game]
		if !seen {
			st := s.ledgerForGame(l.Game)
			if st == nil {
				continue
			}
			list, err := st.List()
			if err != nil {
				return err
			}
			all = list
			ledgers[l.Game] = all
		}
		covered, lost := soldFor(all, l.TradeIDs)
		if lost != "" {
			continue
		}
		missing := l.StockUnits() - l.Removed() - covered
		for _, t := range all {
			if missing <= 0 {
				break
			}
			if claimed[t.ID] || t.Status != "sold" || t.Buyer != buyer || trades.ChannelOf(t) != trades.ChannelSite {
				continue
			}
			if trades.SKU(l.Game, t) != l.StockKey() || t.Qty > missing {
				continue
			}
			claimed[t.ID] = true
			l.TradeIDs = append(l.TradeIDs, t.ID)
			missing -= t.Qty
		}
	}
	return nil
}

// sellStock para na primeira baixa que falha. As que já gravaram ficam nas linhas do
// pedido, para a próxima tentativa não vender a mesma unidade de novo.
func (s *Server) sellStock(o *orders.Order, plan [][]orders.Pick, now time.Time) error {
	buyer := siteBuyer(o)
	date := now.In(saoPaulo).Format("2006-01-02")
	for i, picks := range plan {
		l := &o.Lines[i]
		st := s.ledgerForGame(l.Game)
		for _, p := range picks {
			sold, err := st.Sell(p.TradeID, trades.Sale{
				Qty:          p.Qty,
				SellPrice:    round2(float64(p.Qty) * l.UnitBRL / float64(l.UnitsPerItem())),
				SellCurrency: "BRL",
				SellDate:     date,
				Buyer:        buyer,
				Channel:      trades.ChannelSite,
			})
			if err != nil {
				return fmt.Errorf("baixa falhou em %s: %w", p.TradeID, err)
			}
			l.TradeIDs = append(l.TradeIDs, sold.ID)
			s.queueStockExit(l.Game, sold)
			s.queueLinkedExit(l.Game, sold)
		}
	}
	return nil
}

func (s *Server) returnStock(o *orders.Order, now time.Time) {
	if !o.HoldsStock() {
		return
	}
	touched := make(map[string]bool)
	var notReturned []string
	for i := range o.Lines {
		l := &o.Lines[i]
		st := s.ledgerForGame(l.Game)
		kept := make([]string, 0)
		for _, id := range l.TradeIDs {
			if st == nil {
				o.Notes = appendNote(o.Notes, fmt.Sprintf("estoque não devolvido em %s: ledger desconhecido para %s", id, l.Game))
				kept = append(kept, id)
				notReturned = append(notReturned, id)
				continue
			}
			res, err := st.UnsellSiteSale(id)
			if err != nil {
				o.Notes = appendNote(o.Notes, fmt.Sprintf("estoque não devolvido em %s: %v", id, err))
				kept = append(kept, id)
				notReturned = append(notReturned, id)
				continue
			}
			s.queueStockReturn(l.Game, res.Sale)
			s.queueLinkedReturn(l.Game, res.Sale)
			touched[res.Restored.PurchaseID] = true
			l.ReturnedTradeIDs = append(l.ReturnedTradeIDs, id)
		}
		l.TradeIDs = kept
	}
	o.StockReturnedAt = now
	s.reallocateTouched(o, touched)
	// Antes só a nota guardava a falha, e a unidade seguia vendida e fora da loja (G1297).
	// A devolução roda uma vez por pedido: StockReturnedAt fecha a porta para o reenvio.
	if len(notReturned) > 0 {
		s.logCheckout("pedido #%d: estoque não devolvido em %d unidade(s): %s", o.Number, len(notReturned), strings.Join(notReturned, ", "))
		s.notify("Estoque não devolvido", fmt.Sprintf("Pedido #%d: %d unidade(s) não voltaram ao estoque. Veja as notas do pedido no painel e devolva à mão.", o.Number, len(notReturned)))
	}
}

func (s *Server) reallocateTouched(o *orders.Order, touched map[string]bool) {
	for purchaseID := range touched {
		if err := s.reallocateOrderShipping(purchaseID); err != nil {
			o.Notes = appendNote(o.Notes, "rateio do frete falhou: "+err.Error())
		}
	}
}
