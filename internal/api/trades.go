package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"sort"
	"strings"
	"time"

	"unsafe"

	"opdeals/internal/compare"
	"opdeals/internal/model"
	"opdeals/internal/store"
	"opdeals/internal/trades"
)

// priceLookup returns the market-price lookup and FX rate used to value a game's
// portfolio. Games with a deals snapshot value holdings from the US (TCGplayer)
// side in USD, so the FX rate converts to BRL. BR-only games have no US price,
// so the lookup is nil and FX is 1, making the valuation fall back to each
// trade's manual reference value (RefUSD, carried in BRL) — auto-filled from
// the Liga tracking floor at create time.
func (s *Server) priceLookup(gs *GameStack) (trades.PriceLookup, float64) {
	if gs.Deals == nil {
		return nil, 1
	}
	snap := gs.Deals.Snapshot()
	m := compare.MatcherFor(gs.Game)
	index := s.usdIndex(gs.Deals, snap, m)
	lookup := func(number, name, set string) (float64, string, bool) {
		p, ok := index[m.LookupKey(number, name, set)]
		if !ok {
			return 0, "", false
		}
		return compare.EffectiveUSD(p), p.URL, true
	}
	return lookup, snap.FXRate
}

// usdIndexEntry é o índice de preços de um snapshot. O snapshot só muda inteiro
// (carga ou nova varredura troca a lista de preços), então a lista e a data
// identificam a versão (G1234).
type usdIndexEntry struct {
	prices *model.USPrice
	n      int
	at     time.Time
	index  map[string]model.USPrice
}

// usdIndex devolve o índice de preços do snapshot, montado uma vez por versão em vez
// de a cada pedido. O índice só é lido depois de pronto, então pode ser dividido
// entre pedidos ao mesmo tempo.
func (s *Server) usdIndex(deals *store.Store, snap model.Snapshot, m compare.Matcher) map[string]model.USPrice {
	key := usdIndexEntry{prices: unsafe.SliceData(snap.Prices), n: len(snap.Prices), at: snap.UpdatedAt}
	if v, ok := s.usdIndexes.Load(deals); ok {
		e := v.(*usdIndexEntry)
		if e.prices == key.prices && e.n == key.n && e.at.Equal(key.at) {
			return e.index
		}
	}
	key.index = compare.USDIndex(snap.Prices, m)
	s.usdIndexes.Store(deals, &key)
	return key.index
}

// portfolioOf valora um livro de um jogo. Jogo sem item não monta o índice de
// preços: não há o que valorar, e o resumo sai igual com o câmbio do snapshot (G1234).
func (s *Server) portfolioOf(gs *GameStack, all []trades.Trade, pct float64) trades.PortfolioResponse {
	if len(all) == 0 {
		fx := 1.0
		if gs.Deals != nil {
			fx = gs.Deals.Snapshot().FXRate
		}
		return trades.BuildPortfolio(all, pct, fx, nil)
	}
	lookup, fx := s.priceLookup(gs)
	return trades.BuildPortfolio(all, pct, fx, lookup)
}

// brFloor returns the current Liga floor (BRL) for a card in a given set from the
// game's latest tracking snapshot, used to seed a Pokémon trade's reference value.
func (s *Server) brFloor(gs *GameStack, set, number string) (float64, bool) {
	if gs.Track == nil || set == "" {
		return 0, false
	}
	day, ok, err := gs.Track.LatestDay(set)
	if err != nil || !ok {
		return 0, false
	}
	number = model.NormalizeNumber(number)
	for _, c := range day.Cards {
		if model.NormalizeNumber(c.Number) == number && c.LowBRL > 0 {
			return c.LowBRL, true
		}
	}
	return 0, false
}

// ledgersFor returns the trade ledgers a request may touch, in lookup order: the
// active game's first, then the shared accessories one. Accessories belong to no
// game, so they are stocked once and show up in every game's portfolio.
func (s *Server) ledgersFor(gs *GameStack) []*trades.Store {
	out := make([]*trades.Store, 0, 2)
	if gs.Trades != nil {
		out = append(out, gs.Trades)
	}
	if s.accessories != nil {
		out = append(out, s.accessories)
	}
	return out
}

// forEachLedger walks every trade ledger — one per game, then the shared
// accessories one under the "acessorios" pseudo-game — handing each to fn already
// valued. Accessories are visited exactly once: handleTradesList appends them to
// every game's list, so a caller fanning out over ?game= would count them as many
// times as there are games.
func (s *Server) forEachLedger(pct float64, fn func(id, name string, p trades.PortfolioResponse)) error {
	for _, id := range s.orderedGameIDs() {
		gs := s.games[id]
		if gs.Trades == nil {
			continue
		}
		all, err := gs.Trades.List()
		if err != nil {
			return err
		}
		fn(gs.Game.ID, gs.Game.Name, s.portfolioOf(gs, all, pct))
	}
	if s.accessories == nil {
		return nil
	}
	all, err := s.accessories.List()
	if err != nil {
		return err
	}
	// Accessories carry their own manual value, so no price lookup and fx = 1.
	fn("acessorios", "Acessórios", trades.BuildPortfolio(all, pct, 1, nil))
	return nil
}

// onLedger runs a write against whichever ledger actually holds the id. Trade ids
// are unique across ledgers and every mutation reports ErrNotFound before it
// persists anything, so trying the game's ledger first is free: a miss just means
// the record is an accessory. Callers therefore never have to say which ledger a
// trade lives in.
func onLedger[T any](stores []*trades.Store, fn func(*trades.Store) (T, error)) (T, error) {
	var zero T
	if len(stores) == 0 {
		return zero, trades.ErrNotFound
	}
	for _, st := range stores[:len(stores)-1] {
		v, err := fn(st)
		if !errors.Is(err, trades.ErrNotFound) {
			return v, err
		}
	}
	return fn(stores[len(stores)-1])
}

// tradesListResponse is the per-game portfolio. Its list still carries the
// shared accessories, so the stock screen can show and edit them under any
// game, but its summary counts only the game's own items (G593): summing the
// games no longer counts the accessories once per game. They are summarized
// once, apart, in AccessoriesSummary, the same figures as the accessories row
// of /api/portfolio/all.
type tradesListResponse struct {
	trades.PortfolioResponse
	AccessoriesSummary *trades.Summary `json:"accessoriesSummary,omitempty"`
}

func (s *Server) handleTradesList(w http.ResponseWriter, r *http.Request) {
	gs := s.stackFor(r.URL.Query())
	if gs.Trades == nil {
		http.Error(w, "trades store unavailable", http.StatusServiceUnavailable)
		return
	}
	pct := floatParam(r.URL.Query(), "pct", 90)
	all, err := gs.Trades.List()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	lookup, fx := s.priceLookup(gs)
	// The game's own ledger, summarized before the shared accessories join the
	// list: the same items handlePortfolioAll counts in this game's row. It must
	// happen before the append below, which may reuse the list's spare capacity
	// and whose sort reorders that same memory.
	ownSummary := trades.BuildPortfolio(all, pct, fx, lookup).Summary
	var accSummary *trades.Summary
	if s.accessories != nil {
		acc, err := s.accessories.List()
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		// Accessories carry their own manual value, so no price lookup and fx = 1,
		// as in handlePortfolioAll.
		sum := trades.BuildPortfolio(acc, pct, 1, nil).Summary
		accSummary = &sum
		all = append(all, acc...)
		sort.SliceStable(all, func(i, j int) bool {
			return all[i].CreatedAt.After(all[j].CreatedAt)
		})
	}
	resp := tradesListResponse{PortfolioResponse: trades.BuildPortfolio(all, pct, fx, lookup), AccessoriesSummary: accSummary}
	resp.Summary = ownSummary
	writeJSON(w, resp)
}

// errNoIdentity rejects a trade that names no card at all: without a number or a
// name there is nothing to price, match or show.
var errNoIdentity = errors.New("number or name required")

var errStatusChange = errors.New("o status não muda pelo PUT: use /sell ou /unsell")

// addTrade files a new trade under the right ledger for a game, seeding its
// reference value from whichever market the game has. Shared by the plain
// create endpoint and by adding an item to a purchase order.
func (s *Server) addTrade(gs *GameStack, t trades.Trade) (trades.Trade, error) {
	t.Number = model.NormalizeNumber(t.Number)
	if t.Number == "" && t.Name == "" {
		return trades.Trade{}, errNoIdentity
	}
	// "single" is how callers name a loose card, but the ledger stores it as an
	// empty kind (the PUT already converts it). Stored as "single", the card never
	// reaches the storefront, which only lists empty-kind singles.
	if t.Kind == trades.KindSingle {
		t.Kind = ""
	}
	// A graded slab is not priced by the raw card's market.
	if t.RefUSD == 0 && t.Kind == "" && !trades.IsGraded(t.Condition) {
		if gs.Deals != nil {
			if lookup, _ := s.priceLookup(gs); lookup != nil {
				if usd, _, ok := lookup(t.Number, t.Name, t.Set); ok {
					t.RefUSD = usd
				}
			}
		} else if brl, ok := s.brFloor(gs, t.Set, t.Number); ok {
			t.RefUSD = brl
		}
	}
	return s.ledgerForKind(gs, t.Kind).Add(t)
}

// ledgerForKind is where a record of this kind lives: an accessory is never
// filed under the game that happened to be selected when it was logged. The
// create and the PUT that turns an item into an accessory (G1035) both ask here.
func (s *Server) ledgerForKind(gs *GameStack, kind string) *trades.Store {
	if kind == trades.KindAccessory && s.accessories != nil {
		return s.accessories
	}
	return gs.Trades
}

func (s *Server) handleTradesCreate(w http.ResponseWriter, r *http.Request) {
	gs := s.stackFor(r.URL.Query())
	if gs.Trades == nil {
		http.Error(w, "trades store unavailable", http.StatusServiceUnavailable)
		return
	}
	var t trades.Trade
	if err := json.NewDecoder(r.Body).Decode(&t); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if !trades.ValidChannel(t.Channel) || !trades.ValidWriteOff(t.WriteOff) {
		http.Error(w, "unknown channel or writeOff", http.StatusBadRequest)
		return
	}
	if err := refuseNegativeTrade(t, trades.Trade{}); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if t.Status == "sold" {
		t.SemLastro = true
	}
	created, err := s.addTrade(gs, t)
	if errors.Is(err, errNoIdentity) {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if err == nil {
		err = s.reallocateOrderShipping(created.PurchaseID)
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, created)
}

func (s *Server) handleTradesUpdate(w http.ResponseWriter, r *http.Request) {
	gs := s.stackFor(r.URL.Query())
	if gs.Trades == nil {
		http.Error(w, "trades store unavailable", http.StatusServiceUnavailable)
		return
	}
	id := r.PathValue("id")
	var patch map[string]json.RawMessage
	if err := json.NewDecoder(r.Body).Decode(&patch); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	confirmRename := takeRenameConfirm(patch)
	dry, err := patchTrade(trades.Trade{}, patch)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if !trades.ValidChannel(dry.Channel) || !trades.ValidWriteOff(dry.WriteOff) {
		http.Error(w, "unknown channel or writeOff", http.StatusBadRequest)
		return
	}
	if refused, err := s.refuseNegativeWrite(gs, map[string]trades.Trade{id: dry}); refused != nil {
		http.Error(w, refused.Error(), http.StatusBadRequest)
		return
	} else if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	// G1035: o item do jogo que vira acessório muda de estoque nesta mesma
	// edição. Antes de gravar, o PUT confere pedido e carrinho do site.
	moving := false
	formerSlug := ""
	if cur, found, err := findTrade(gs.Trades, id); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	} else if found {
		if next, err := patchTrade(cur, patch); err == nil && s.ledgerForKind(gs, next.Kind) != gs.Trades {
			reason, err := s.accessoryMoveBlocker(gs.Game.ID, cur)
			if err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
			if reason != "" {
				http.Error(w, reason, http.StatusConflict)
				return
			}
			moving = true
			formerSlug = trades.Slug(gs.Game.ID, cur)
		}
	}
	// G332: a troca de código confere pedido, carrinho e o que guarda o código
	// velho. A troca de estoque acima já tem a trava dela.
	if !moving && !s.renameGuard(w, gs, id, patch, confirmRename) {
		return
	}
	var patchErr error
	prevPurchase := ""
	prevQty := 0
	mutate := func(t *trades.Trade) {
		prevPurchase = t.PurchaseID
		prevQty = t.Qty
		next, err := patchTrade(*t, patch)
		if err == nil && next.Status != t.Status {
			err = errStatusChange
		}
		if err != nil {
			patchErr = err
			return
		}
		*t = next
	}
	updated, err := onLedger(s.ledgersFor(gs), func(st *trades.Store) (trades.Trade, error) {
		return st.Update(id, mutate)
	})
	if errors.Is(err, trades.ErrNotFound) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if err == nil {
		err = patchErr
	}
	if errors.Is(err, errStatusChange) {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if err == nil && touchesOrderShipping(patch) {
		err = s.reallocateOrders(prevPurchase, updated.PurchaseID)
		if err == nil {
			updated, err = onLedger(s.ledgersFor(gs), func(st *trades.Store) (trades.Trade, error) {
				return st.Update(id, func(*trades.Trade) {})
			})
		}
	}
	if err == nil && moving {
		updated, err = s.moveToAccessories(gs, id, formerSlug)
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if updated.Status == "holding" && updated.Kind != trades.KindAccessory {
		s.queueLinkedLiga(gs.Game.ID, gs.Trades, updated, updated.Qty-prevQty, "quantidade ajustada: "+updated.Name)
	}
	writeJSON(w, updated)
}

func touchesOrderShipping(patch map[string]json.RawMessage) bool {
	for _, k := range []string{"qty", "buyBRL", "purchaseID", "status"} {
		if _, ok := patch[k]; ok {
			return true
		}
	}
	return false
}

func patchTrade(cur trades.Trade, patch map[string]json.RawMessage) (trades.Trade, error) {
	base, err := json.Marshal(cur)
	if err != nil {
		return trades.Trade{}, err
	}
	fields := map[string]json.RawMessage{}
	if err := json.Unmarshal(base, &fields); err != nil {
		return trades.Trade{}, err
	}
	for k, v := range patch {
		fields[k] = v
	}
	merged, err := json.Marshal(fields)
	if err != nil {
		return trades.Trade{}, err
	}
	var next trades.Trade
	if err := json.Unmarshal(merged, &next); err != nil {
		return trades.Trade{}, err
	}
	next.ID = cur.ID
	next.CreatedAt = cur.CreatedAt
	next.OrderShippingBRL = cur.OrderShippingBRL
	next.Number = model.NormalizeNumber(next.Number)
	if next.RefUSD == 0 {
		next.RefUSD = cur.RefUSD
	}
	if next.ManualBRL == 0 {
		next.ManualBRL = cur.ManualBRL
	}
	switch next.Kind {
	case "":
		next.Kind = cur.Kind
	case trades.KindSingle:
		next.Kind = ""
	}
	if next.PurchaseID == "" {
		next.PurchaseID = cur.PurchaseID
	}
	if next.PurchaseID != cur.PurchaseID {
		next.OrderShippingBRL = 0
	}
	_, hasChannel := patch["channel"]
	_, hasWriteOff := patch["writeOff"]
	if hasChannel && !hasWriteOff && cur.WriteOff == "" {
		next.WriteOff = trades.WriteOffOf(cur)
	}
	if next.WriteOff != "" {
		next.SellPrice = 0
	}
	if next.Status == "" {
		next.Status = cur.Status
	}
	if next.Photos == nil {
		next.Photos = cur.Photos
	}
	next.FormerSlugs = cur.FormerSlugs
	if next.ImageURL == "" && len(next.Photos) > 0 {
		next.ImageURL = next.Photos[0]
	}
	return next, nil
}

func (s *Server) handleTradesSell(w http.ResponseWriter, r *http.Request) {
	gs := s.stackFor(r.URL.Query())
	if gs.Trades == nil {
		http.Error(w, "trades store unavailable", http.StatusServiceUnavailable)
		return
	}
	var in struct {
		Qty          int     `json:"qty"`
		SellPrice    float64 `json:"sellPrice"`
		SellCurrency string  `json:"sellCurrency"`
		SellDate     string  `json:"sellDate"`
		Buyer        string  `json:"buyer"`
		Channel      string  `json:"channel"`
		WriteOff     string  `json:"writeOff"`
		// SellReserved confirma a venda de item que um pedido do site reserva (lote 151).
		SellReserved bool `json:"sellReserved"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if !trades.ValidChannel(in.Channel) || !trades.ValidWriteOff(in.WriteOff) {
		http.Error(w, "unknown channel or writeOff", http.StatusBadRequest)
		return
	}
	if in.WriteOff != "" {
		in.SellPrice = 0
	}
	if err := refuseNegativeTrade(trades.Trade{Qty: in.Qty, SellPrice: in.SellPrice}, trades.Trade{}); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	sale := trades.Sale{
		Qty:          in.Qty,
		SellPrice:    in.SellPrice,
		SellCurrency: in.SellCurrency,
		SellDate:     in.SellDate,
		Buyer:        in.Buyer,
		Channel:      in.Channel,
		WriteOff:     in.WriteOff,
	}
	now := time.Now()
	siteOrders, err := s.counterReservation(gs, r.PathValue("id"), in.Qty, now)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if len(siteOrders) > 0 && !in.SellReserved {
		writeError(w, http.StatusConflict, map[string]any{
			"error":   counterReservedText(siteOrders),
			"motivo":  counterReservedReason,
			"pedidos": siteOrders,
		})
		return
	}
	sold, err := onLedger(s.ledgersFor(gs), func(st *trades.Store) (trades.Trade, error) {
		return st.Sell(r.PathValue("id"), sale)
	})
	if errors.Is(err, trades.ErrNotFound) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if errors.Is(err, trades.ErrAlreadySold) {
		http.Error(w, err.Error(), http.StatusConflict)
		return
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	game := gs.Game.ID
	if sold.Kind == trades.KindAccessory {
		game = accessoryGameID
	}
	s.queueStockExit(game, sold)
	s.queueLinkedExit(game, sold)
	writeJSON(w, counterSale{Trade: sold, SiteOrders: s.markCounterSold(siteOrders, now)})
}

// counterSale é o item vendido mais os pedidos do site que ficaram com a nota de
// item vendido no balcão.
type counterSale struct {
	trades.Trade
	SiteOrders []int `json:"siteOrders,omitempty"`
}

func (s *Server) handleTradesUnsell(w http.ResponseWriter, r *http.Request) {
	gs := s.stackFor(r.URL.Query())
	if gs.Trades == nil {
		http.Error(w, "trades store unavailable", http.StatusServiceUnavailable)
		return
	}
	res, err := onLedger(s.ledgersFor(gs), func(st *trades.Store) (trades.Unsold, error) {
		return st.Unsell(r.PathValue("id"))
	})
	if errors.Is(err, trades.ErrNotFound) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if errors.Is(err, trades.ErrNotSold) || errors.Is(err, trades.ErrSiteSale) {
		http.Error(w, err.Error(), http.StatusConflict)
		return
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	game := gs.Game.ID
	if res.Sale.Kind == trades.KindAccessory {
		game = accessoryGameID
	}
	s.queueStockReturn(game, res.Sale)
	s.queueLinkedReturn(game, res.Sale)
	// Venda pelo painel desfeita: o pedido do site que ainda reserva o item perde a marca (lote 151).
	s.clearCounterSold(game, res.Sale, time.Now())
	if err := s.reallocateOrderShipping(res.Restored.PurchaseID); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, res.Restored)
}

// siteSaleCancelText é o aviso do cancelamento de uma venda do site (G1331).
const siteSaleCancelText = "Venda do site: o cancelamento e o estorno são feitos no pedido, em Pedidos."

// cancelSaleResponse é o registro do cancelamento, o lote que recebeu as unidades
// (em "devolver") e se a venda já estava cancelada antes deste pedido.
type cancelSaleResponse struct {
	Cancellation trades.Cancellation `json:"cancellation"`
	Restored     *trades.Trade       `json:"restored,omitempty"`
	Already      bool                `json:"already"`
}

// handleTradesCancel cancela uma venda do painel (G1331): "devolver" põe as
// unidades de volta no estoque, como o desfazer, com a mesma fila da Liga;
// "duplicada" apaga a linha sem mexer no estoque. A venda fica registrada como
// cancelada. Pedido repetido devolve o registro de antes, sem mexer no estoque.
// Venda do site não se cancela aqui: sem estorno e sem mudar o pedido.
func (s *Server) handleTradesCancel(w http.ResponseWriter, r *http.Request) {
	gs := s.stackFor(r.URL.Query())
	if gs.Trades == nil {
		http.Error(w, "trades store unavailable", http.StatusServiceUnavailable)
		return
	}
	var in struct {
		Option string `json:"option"`
		Reason string `json:"reason"`
		By     string `json:"by"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	res, err := onLedger(s.ledgersFor(gs), func(st *trades.Store) (trades.Cancelled, error) {
		return st.Cancel(r.PathValue("id"), trades.CancelInput{Option: in.Option, Reason: in.Reason, By: in.By})
	})
	switch {
	case errors.Is(err, trades.ErrNotFound):
		http.Error(w, "not found", http.StatusNotFound)
		return
	case errors.Is(err, trades.ErrSiteSale):
		writeError(w, http.StatusConflict, map[string]any{"error": siteSaleCancelText})
		return
	case errors.Is(err, trades.ErrNotSold):
		http.Error(w, err.Error(), http.StatusConflict)
		return
	case errors.Is(err, trades.ErrSemLastro):
		writeError(w, http.StatusConflict, map[string]any{"error": err.Error()})
		return
	case errors.Is(err, trades.ErrCancelOption), errors.Is(err, trades.ErrCancelReason):
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	case err != nil:
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	out := cancelSaleResponse{Cancellation: res.Cancellation, Already: res.Already}
	if res.Already {
		writeJSON(w, out)
		return
	}
	sale := res.Cancellation.Sale
	game := gs.Game.ID
	if sale.Kind == trades.KindAccessory {
		game = accessoryGameID
	}
	purchase := sale.PurchaseID
	if res.Cancellation.Option == trades.CancelRestock {
		s.queueStockReturn(game, sale)
		s.queueLinkedReturn(game, sale)
		s.clearCounterSold(game, sale, time.Now())
		out.Restored = &res.Restored
		purchase = res.Restored.PurchaseID
	}
	if err := s.reallocateOrders(sale.PurchaseID, purchase); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, out)
}

func (s *Server) handleTradesDelete(w http.ResponseWriter, r *http.Request) {
	gs := s.stackFor(r.URL.Query())
	if gs.Trades == nil {
		http.Error(w, "trades store unavailable", http.StatusServiceUnavailable)
		return
	}
	owners, err := s.purchaseIDsOf([]string{r.PathValue("id")})
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	_, err = onLedger(s.ledgersFor(gs), func(st *trades.Store) (struct{}, error) {
		return struct{}{}, st.Delete(r.PathValue("id"))
	})
	if errors.Is(err, trades.ErrNotFound) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if err == nil {
		err = s.reallocateOrders(owners...)
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]bool{"ok": true})
}

// handleTradesMerge collapses several holdings into one, summing quantity and
// shipping and averaging the buy price (see trades.Store.Merge). The selection
// must sit in a single ledger: game holdings merge with game holdings and
// accessories with accessories, never across the two.
func (s *Server) handleTradesMerge(w http.ResponseWriter, r *http.Request) {
	gs := s.stackFor(r.URL.Query())
	if gs.Trades == nil {
		http.Error(w, "trades store unavailable", http.StatusServiceUnavailable)
		return
	}
	var in struct {
		IDs []string `json:"ids"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	owners, err := s.purchaseIDsOf(in.IDs)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	// G1241: o lote que fica guarda os endereços do site dos que somem. O slug
	// leva o jogo, e os acessórios saem no site sob o jogo "acessorios".
	merged, err := onLedger(s.ledgersFor(gs), func(st *trades.Store) (trades.Trade, error) {
		gameID := gs.Game.ID
		if st == s.accessories {
			gameID = accessoryGameID
		}
		return st.MergeKeepingSlugs(in.IDs, func(t trades.Trade) string { return trades.Slug(gameID, t) })
	})
	if errors.Is(err, trades.ErrNotFound) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if err := s.reallocateOrders(owners...); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, merged)
}

type quoteMatch struct {
	Number     string  `json:"number"`
	Name       string  `json:"name"`
	Set        string  `json:"set"`
	Variant    string  `json:"variant,omitempty"`
	MarketUSD  float64 `json:"marketUSD"`
	MarketBRL  float64 `json:"marketBRL"`
	LigaLowBRL float64 `json:"ligaLowBRL,omitempty"`
	LigaAvgBRL float64 `json:"ligaAvgBRL,omitempty"`
	LigaURL    string  `json:"ligaUrl,omitempty"`
	ProductID  int     `json:"productID,omitempty"`
}

type quoteResponse struct {
	FXRate  float64      `json:"fxRate"`
	Matches []quoteMatch `json:"matches"`
}

func quoteRank(q, number, name string) int {
	ln := strings.ToLower(number)
	lm := strings.ToLower(name)
	switch {
	case ln == q || lm == q:
		return 0
	case strings.HasPrefix(ln, q) || strings.HasPrefix(lm, q):
		return 1
	case strings.Contains(ln, q):
		return 2
	default:
		return 3
	}
}

func quoteLimit(q map[string][]string) int {
	limit := intParam(q, "limit", 25)
	if limit < 1 {
		limit = 1
	}
	if limit > 100 {
		limit = 100
	}
	return limit
}

func (s *Server) handleTradesQuote(w http.ResponseWriter, r *http.Request) {
	gs := s.stackFor(r.URL.Query())
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	limit := quoteLimit(r.URL.Query())
	resp := quoteResponse{Matches: []quoteMatch{}}
	if q == "" {
		writeJSON(w, resp)
		return
	}
	if r.URL.Query().Get("kind") == "sealed" {
		s.quoteSealed(gs, q, limit, &resp)
		writeJSON(w, resp)
		return
	}
	if gs.Deals == nil {
		s.quoteFromTracking(gs, q, limit, &resp)
		writeJSON(w, resp)
		return
	}
	snap := gs.Deals.Snapshot()
	resp.FXRate = snap.FXRate
	m := compare.MatcherFor(gs.Game)
	brIndex := compare.BRIndex(snap.Listings, m)
	brPrint := compare.BRPrintIndex(snap.Listings, m)
	for _, p := range snap.Prices {
		if !strings.Contains(strings.ToLower(p.Number), q) && !strings.Contains(strings.ToLower(p.Name), q) {
			continue
		}
		usd := compare.EffectiveUSD(p)
		if usd <= 0 {
			continue
		}
		brl := 0.0
		if snap.FXRate > 0 {
			brl = usd / snap.FXRate
		}
		set := p.SetCode
		if set == "" {
			set = setFromNumber(p.Number)
		}
		match := quoteMatch{
			Number:    p.Number,
			Name:      p.Name,
			Set:       set,
			Variant:   p.Variant,
			MarketUSD: usd,
			MarketBRL: brl,
			ProductID: p.ProductID,
		}
		l, ok := brPrint[m.PrintKey(p.Number, p.Name, p.SetCode)]
		if !ok {
			l, ok = brIndex[m.Key(p.Number, p.Name, p.SetCode)]
		}
		if ok {
			match.LigaLowBRL = l.LowBRL
			match.LigaAvgBRL = l.AvgBRL
			match.LigaURL = l.URL
		}
		resp.Matches = append(resp.Matches, match)
	}
	sort.SliceStable(resp.Matches, func(i, j int) bool {
		ri := quoteRank(q, resp.Matches[i].Number, resp.Matches[i].Name)
		rj := quoteRank(q, resp.Matches[j].Number, resp.Matches[j].Name)
		if ri != rj {
			return ri < rj
		}
		return resp.Matches[i].MarketUSD > resp.Matches[j].MarketUSD
	})
	if len(resp.Matches) > limit {
		resp.Matches = resp.Matches[:limit]
	}
	writeJSON(w, resp)
}

// quoteFromTracking answers a BR-only (Pokémon) quote from the game's latest
// tracking snapshots, returning the Liga floor in BRL. FXRate is 1 so the UI can
// treat MarketBRL/MarketUSD interchangeably for a BR-priced portfolio.
func (s *Server) quoteFromTracking(gs *GameStack, q string, limit int, resp *quoteResponse) {
	resp.FXRate = 1
	if gs.Track == nil {
		return
	}
	for _, set := range s.trackSets(gs) {
		day, ok, err := gs.Track.LatestDay(set)
		if err != nil || !ok {
			continue
		}
		for _, c := range day.Cards {
			if !strings.Contains(strings.ToLower(c.Number), q) && !strings.Contains(strings.ToLower(c.Name), q) {
				continue
			}
			if c.LowBRL <= 0 {
				continue
			}
			resp.Matches = append(resp.Matches, quoteMatch{
				Number:     c.Number,
				Name:       c.Name,
				Set:        set,
				MarketUSD:  c.LowBRL,
				MarketBRL:  c.LowBRL,
				LigaLowBRL: c.LowBRL,
				LigaURL:    c.URL,
			})
		}
	}
	sort.SliceStable(resp.Matches, func(i, j int) bool {
		ri := quoteRank(q, resp.Matches[i].Number, resp.Matches[i].Name)
		rj := quoteRank(q, resp.Matches[j].Number, resp.Matches[j].Name)
		if ri != rj {
			return ri < rj
		}
		return resp.Matches[i].MarketBRL > resp.Matches[j].MarketBRL
	})
	if len(resp.Matches) > limit {
		resp.Matches = resp.Matches[:limit]
	}
}

func (s *Server) quoteSealed(gs *GameStack, q string, limit int, resp *quoteResponse) {
	resp.FXRate = 1
	if gs.Track == nil {
		return
	}
	day, ok, err := gs.Track.LatestDay("SEALED")
	if err != nil || !ok {
		return
	}
	for _, c := range day.Cards {
		if !strings.Contains(strings.ToLower(c.Number), q) && !strings.Contains(strings.ToLower(c.Name), q) {
			continue
		}
		resp.Matches = append(resp.Matches, quoteMatch{
			Number:  c.Number,
			Name:    c.Name,
			Set:     "SEALED",
			LigaURL: c.URL,
		})
	}
	sort.SliceStable(resp.Matches, func(i, j int) bool {
		return quoteRank(q, resp.Matches[i].Number, resp.Matches[i].Name) < quoteRank(q, resp.Matches[j].Number, resp.Matches[j].Name)
	})
	if len(resp.Matches) > limit {
		resp.Matches = resp.Matches[:limit]
	}
}

func setFromNumber(number string) string {
	if i := strings.IndexByte(number, '-'); i > 0 {
		return number[:i]
	}
	return number
}
