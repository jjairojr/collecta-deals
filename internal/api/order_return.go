package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"time"

	"opdeals/internal/orders"
	"opdeals/internal/syncqueue"
	"opdeals/internal/trades"
)

// adminOrder é o pedido como o painel o lê: cada linha diz o que ainda está fora do
// estoque e quanto foi pago por ela.
type adminOrder struct {
	orders.Order
	Lines []adminLine `json:"lines"`
	// Packages são os pacotes da etiqueta (G841), sem valor declarado. Ausente: o
	// pedido não vai pela transportadora.
	Packages []labelPackage `json:"packages,omitempty"`
}

type adminLine struct {
	orders.Line
	// UnitsOut são as unidades soltas ainda vendidas neste pedido. Ausente: o estoque
	// não pôde ser lido.
	UnitsOut *int `json:"unitsOut,omitempty"`
	// PaidBRL é o valor da linha com a parte dela no cupom, como foi ao Mercado Pago.
	PaidBRL float64 `json:"paidBRL"`
	// Resale é o preço com que cada parte volta à venda, da primeira que volta à última. Só
	// vem quando alguma volta mais barata que SiteBRL, o preço do produto no site: aí todas
	// as unidades passam a sair pelo menor.
	Resale  []resalePart `json:"resale,omitempty"`
	SiteBRL float64      `json:"siteBRL,omitempty"`
}

type resalePart struct {
	Units  int     `json:"units"`
	AskBRL float64 `json:"askBRL"`
}

func (s *Server) adminOrders(all []orders.Order) []adminOrder {
	now := s.psNow()
	held := make(map[string]*heldStock)
	out := make([]adminOrder, 0, len(all))
	for _, o := range all {
		view := adminOrder{Order: o, Lines: make([]adminLine, 0, len(o.Lines)), Packages: labelPackages(o)}
		if f := o.TrackingFailure; f != nil && !sameTracking(f.Code, o.TrackingCode) {
			view.TrackingFailure = nil
		}
		if view.TrackingFailure == nil {
			view.TrackingFailure = trackingUntold(o, now)
		}
		shares := discountShares(o.Lines, cents(o.Totals.DiscountBRL))
		for i, l := range o.Lines {
			line := adminLine{Line: l, PaidBRL: brl(lineCents(l) - shares[i])}
			stock, read := held[l.Game]
			if !read {
				stock, _ = s.readStock(l.Game)
				held[l.Game] = stock
			}
			if stock != nil {
				n := unitsOut(l, stock.sold)
				line.UnitsOut = &n
				line.Resale, line.SiteBRL = s.resaleOf(l, stock)
			}
			view.Lines = append(view.Lines, line)
		}
		out = append(out, view)
	}
	return out
}

func (s *Server) adminOrder(o orders.Order) adminOrder {
	return s.adminOrders([]orders.Order{o})[0]
}

// heldStock é o estoque de um jogo, lido uma vez para todos os pedidos da resposta.
type heldStock struct {
	all []trades.Trade
	// sold é quantas unidades cada venda tem. Só conta o que segue vendido: uma venda
	// desfeita que o pedido ainda cita não pode voltar ao estoque outra vez.
	sold map[string]int
	// site é o preço de cada produto no site. Só é feito quando alguém pergunta.
	site map[string]float64
}

func (s *Server) readStock(game string) (*heldStock, error) {
	st := s.ledgerForGame(game)
	if st == nil {
		return nil, fmt.Errorf("estoque desconhecido para %s", game)
	}
	all, err := st.List()
	if err != nil {
		return nil, err
	}
	sold := make(map[string]int)
	for _, t := range all {
		if t.Status == "sold" {
			sold[t.ID] = max(t.Qty, 1)
		}
	}
	return &heldStock{all: all, sold: sold}, nil
}

// sitePrices é o menor preço de cada produto à venda no site, que vale para todas as unidades.
func (s *Server) sitePrices(game string, all []trades.Trade) map[string]float64 {
	out := make(map[string]float64)
	stock, _, err := s.expandStock(game, all)
	if err != nil {
		return out
	}
	for _, t := range stock {
		if item, ok := storefrontItemFor(t, game, "", 0, nil); ok && (out[item.SKU] == 0 || item.AskBRL < out[item.SKU]) {
			out[item.SKU] = item.AskBRL
		}
	}
	return out
}

func (s *Server) resaleOf(l orders.Line, stock *heldStock) (parts []resalePart, site float64) {
	cheaper := false
	for _, id := range slices.Backward(l.TradeIDs) {
		units := stock.sold[id]
		if units == 0 {
			continue
		}
		part := resalePart{Units: units}
		t := stock.all[slices.IndexFunc(stock.all, func(t trades.Trade) bool { return t.ID == id })]
		if trades.ReturnsAlone(stock.all, t) {
			t.Status = "holding"
			back := withPriceActions(l.Game, []trades.Trade{t}, priceActionNow())[0]
			if item, ok := storefrontItemFor(back, l.Game, "", 0, nil); ok {
				if stock.site == nil {
					stock.site = s.sitePrices(l.Game, stock.all)
				}
				site = stock.site[item.SKU]
				part.AskBRL = item.AskBRL
				cheaper = cheaper || item.AskBRL < site
			}
		}
		parts = append(parts, part)
	}
	if !cheaper {
		return nil, 0
	}
	return parts, site
}

func unitsOut(l orders.Line, sold map[string]int) int {
	n := 0
	for _, id := range l.TradeIDs {
		n += sold[id]
	}
	return n
}

// returnChoice é uma linha escolhida no painel. Out é quantas unidades a tela mostrava fora:
// se mudou, outro aparelho mexeu no pedido e nada é gravado.
type returnChoice struct {
	Line  int `json:"line"`
	Units int `json:"units"`
	Out   int `json:"out"`
}

// refusal é uma recusa que não gravou nada.
type refusal struct {
	status  int
	message string
}

func (r *refusal) Error() string { return r.message }

func refuse(format string, args ...any) error {
	return &refusal{status: http.StatusConflict, message: fmt.Sprintf(format, args...)}
}

const orderChanged = "Esse pedido mudou. Atualize a página."

// handleOrderReturnStock devolve ao estoque o que foi escolhido. Sem escolha devolve tudo, só
// em pedido reembolsado ou cancelado.
func (s *Server) handleOrderReturnStock(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Lines []returnChoice `json:"lines"`
	}
	s.changeReturns(w, r, &in, func(o *orders.Order, now time.Time) (string, error) {
		status := orders.EffectiveStatus(*o, now)
		if len(in.Lines) > 0 {
			return s.returnChosen(o, status, in.Lines, now)
		}
		if !releasesStock(status) || !o.HoldsStock() {
			return "", refuse("nada a devolver: só pedido reembolsado ou cancelado que ainda segura estoque")
		}
		s.returnStock(o, now)
		return "", nil
	})
}

// handleOrderUndoReturn põe de volta no pedido o que uma devolução tirou dele.
func (s *Server) handleOrderUndoReturn(w http.ResponseWriter, r *http.Request) {
	var in struct {
		ID string `json:"id"`
	}
	s.changeReturns(w, r, &in, func(o *orders.Order, now time.Time) (string, error) {
		return "", s.undoReturn(o, in.ID, now)
	})
}

// changeReturns roda change com o pedido travado. O texto que ela devolve é de uma mudança
// feita pela metade: o pedido é gravado como ficou, e a tela recebe o motivo.
func (s *Server) changeReturns(w http.ResponseWriter, r *http.Request, in any, change func(o *orders.Order, now time.Time) (string, error)) {
	if !s.requireAdmin(w, r) {
		return
	}
	if err := json.NewDecoder(r.Body).Decode(in); err != nil && !errors.Is(err, io.EOF) {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	var half string
	o, err := s.Checkout.Orders.Transact(r.PathValue("id"), func(o *orders.Order) (err error) {
		half, err = change(o, time.Now())
		return err
	})
	var no *refusal
	switch {
	case errors.Is(err, orders.ErrNotFound):
		http.Error(w, "not found", http.StatusNotFound)
	case errors.As(err, &no):
		http.Error(w, no.message, no.status)
	case err != nil:
		http.Error(w, err.Error(), http.StatusInternalServerError)
	case half != "":
		halfWritten(w)
		http.Error(w, half, http.StatusConflict)
	default:
		writeJSON(w, s.adminOrder(o))
	}
}

func (s *Server) returnChosen(o *orders.Order, status orders.Status, chosen []returnChoice, now time.Time) (half string, err error) {
	if !status.Live() && !releasesStock(status) {
		return "", refuse("só dá para devolver item de pedido pago, enviado, entregue, reembolsado ou cancelado")
	}
	sold := make([]map[string]int, len(o.Lines))
	out := make([]int, len(o.Lines))
	total := 0
	for i, l := range o.Lines {
		stock, err := s.readStock(l.Game)
		if err != nil {
			return "", err
		}
		sold[i] = stock.sold
		out[i] = unitsOut(l, sold[i])
		total += out[i]
	}
	seen := make(map[int]bool, len(chosen))
	for _, c := range chosen {
		if c.Line < 0 || c.Line >= len(o.Lines) || c.Units < 1 || seen[c.Line] || c.Units > c.Out {
			return "", &refusal{status: http.StatusBadRequest, message: "escolha de itens inválida: atualize a página"}
		}
		seen[c.Line] = true
		if out[c.Line] != c.Out {
			return "", refuse("%s", changedText(o.Lines[c.Line].StockUnits(), out[c.Line], c.Out))
		}
		total -= c.Units
	}
	if status.Live() && total == 0 {
		if status == orders.StatusPaid || status == orders.StatusVault {
			return "", refuse("Isso é o pedido inteiro. Mude o status para Reembolsado.")
		}
		return "", refuse("Isso é o pedido inteiro. Mude o status para Reembolsado e depois toque em Devolver ao estoque.")
	}

	done := make([]string, 0, len(chosen))
	touched := make(map[string]bool)
	for _, c := range chosen {
		l := &o.Lines[c.Line]
		if err := s.returnUnits(l, sold[c.Line], c.Units, orders.NewReturn(status, now), touched); err != nil {
			if len(done) == 0 {
				return "", fmt.Errorf("nada voltou ao estoque: %w", err)
			}
			half = fmt.Sprintf("Só parte voltou: %s; %s não. Motivo: %v. Confira o pedido e devolva o que faltou.", strings.Join(done, ", "), l.Name, err)
			break
		}
		done = append(done, fmt.Sprintf("%d× %s voltou", c.Units, l.Name))
	}
	if !status.Live() && !o.HoldsStock() {
		o.StockReturnedAt = now
	}
	s.reallocateTouched(o, touched)
	return half, nil
}

func changedText(units, out, shown int) string {
	back := units - out
	if out > shown || back < 1 {
		return orderChanged
	}
	verb := "voltou"
	if back > 1 {
		verb = "voltaram"
	}
	return fmt.Sprintf("Esse pedido mudou: %d de %d já %s. Atualize a página.", back, units, verb)
}

// returnUnits devolve units unidades da linha, da última venda para a primeira. Cada uma volta
// ao lote de onde saiu.
func (s *Server) returnUnits(l *orders.Line, sold map[string]int, units int, back orders.Return, touched map[string]bool) error {
	parts := make([]trades.Part, 0, 1)
	for _, id := range slices.Backward(l.TradeIDs) {
		if take := min(sold[id], units); take > 0 {
			parts = append(parts, trades.Part{SaleID: id, Qty: take})
			units -= take
		}
	}
	res, err := s.ledgerForGame(l.Game).UnsellParts(parts)
	if err != nil {
		return err
	}
	for _, u := range res {
		back.Units += u.Sale.Qty
		back.Parts = append(back.Parts, orders.ReturnPart{
			SaleID: u.Sale.ID, LotID: u.Restored.ID, Units: u.Sale.Qty,
			PriceBRL: u.Sale.SellPrice, SellDate: u.Sale.SellDate, Buyer: u.Sale.Buyer,
		})
		if u.Sale.Qty == sold[u.Sale.ID] {
			l.TradeIDs = slices.DeleteFunc(l.TradeIDs, func(id string) bool { return id == u.Sale.ID })
			l.ReturnedTradeIDs = append(l.ReturnedTradeIDs, u.Sale.ID)
		}
		touched[u.Restored.PurchaseID] = true
		s.queuePartReturn(l.Game, u.Sale)
	}
	l.Returns = append(l.Returns, back)
	return nil
}

func (s *Server) undoReturn(o *orders.Order, id string, now time.Time) error {
	i, at, ok := o.FindReturn(id)
	if !ok {
		return refuse("Essa devolução já foi desfeita. Atualize a página.")
	}
	l := &o.Lines[i]
	back := l.Returns[at]
	status := orders.EffectiveStatus(*o, now)
	if !status.Live() || !back.Live {
		return refuse("só dá para desfazer com o pedido pago, enviado ou entregue")
	}
	if !back.Shipped && status != orders.StatusPaid && status != orders.StatusVault {
		return refuse("esse item saiu antes do envio, e o pedido já foi enviado: não dá para desfazer")
	}
	st := s.ledgerForGame(l.Game)
	if st == nil {
		return fmt.Errorf("estoque desconhecido para %s", l.Game)
	}
	again := make([]trades.Resale, 0, len(back.Parts))
	for _, p := range back.Parts {
		again = append(again, trades.Resale{LotID: p.LotID, Sale: trades.Sale{
			Qty: p.Units, SellPrice: p.PriceBRL, SellCurrency: "BRL",
			SellDate: p.SellDate, Buyer: p.Buyer, Channel: trades.ChannelSite,
		}})
	}
	sold, err := st.Resell(again)
	var gone *trades.GoneError
	if errors.As(err, &gone) {
		return refuse("%s", goneText(gone))
	}
	if err != nil {
		return err
	}
	touched := make(map[string]bool)
	for n, t := range sold {
		l.TradeIDs = append(l.TradeIDs, t.ID)
		touched[t.PurchaseID] = true
		s.queuePartUndo(l.Game, back.Parts[n].SaleID, t)
	}
	l.Returns = slices.Delete(l.Returns, at, at+1)
	s.reallocateTouched(o, touched)
	return nil
}

func goneText(e *trades.GoneError) string {
	if !e.Sold {
		return "O lote mudou no Estoque: foi juntado ou excluído. Nada mudou."
	}
	switch {
	case e.Of == 1:
		return "Esta unidade já foi vendida a outro cliente. Nada mudou."
	case e.Gone == 1:
		return fmt.Sprintf("1 das %d unidades já foi vendida a outro cliente. Nada mudou.", e.Of)
	case e.Gone == e.Of:
		return fmt.Sprintf("As %d unidades já foram vendidas a outro cliente. Nada mudou.", e.Of)
	}
	return fmt.Sprintf("%d das %d unidades já foram vendidas a outro cliente. Nada mudou.", e.Gone, e.Of)
}

// queuePartReturn acerta a fila da Liga com a parte de uma venda que voltou: diminui a retirada
// que ninguém fez ainda e, do que já foi retirado, pede a reposição.
func (s *Server) queuePartReturn(game string, back trades.Trade) {
	s.swapLiga(game, back.ID, back, back.Qty, "devolução de parte do pedido")
	if content, units, ok := s.linkedOnLiga(game, s.ledgerForGame(game), back); ok {
		s.swapLiga(game, linkedTaskID(back.ID), content, back.Qty*units, "devolução de parte do pedido: "+back.Name)
	}
}

// queuePartUndo é o caminho de volta: cancela a reposição pendente da venda de antes e pede a
// retirada do que já foi reposto.
func (s *Server) queuePartUndo(game, saleID string, sold trades.Trade) {
	left := sold.Qty - s.reduceLiga(saleID, syncqueue.ActionRestore, sold.Qty)
	s.queueLigaTask(game, sold, sold.ID, -left, "devolução desfeita")
	if content, units, ok := s.linkedOnLiga(game, s.ledgerForGame(game), sold); ok {
		left := sold.Qty*units - s.reduceLiga(linkedTaskID(saleID), syncqueue.ActionRestore, sold.Qty*units)
		s.queueLigaTask(game, content, linkedTaskID(sold.ID), -left, "devolução desfeita: "+sold.Name)
	}
}

func (s *Server) swapLiga(game, taskID string, t trades.Trade, qty int, reason string) {
	s.queueLigaTask(game, t, taskID, qty-s.reduceLiga(taskID, syncqueue.ActionRemove, qty), reason)
}

func (s *Server) reduceLiga(taskID, action string, qty int) int {
	if s.SyncQueue == nil {
		return 0
	}
	n, err := s.SyncQueue.ReduceOpen(taskID, action, qty, fmt.Sprintf("menos %d", qty))
	if err != nil {
		fmt.Printf("[SYNC] falha ao acertar a pendência %s: %v\n", taskID, err)
	}
	return n
}
