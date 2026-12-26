package api

import (
	"encoding/json"
	"fmt"
	"log"
	"math"
	"net/http"
	"opdeals/internal/pricing"
	"regexp"
	"strconv"
	"strings"
	"time"

	"opdeals/internal/kits"
	"opdeals/internal/trades"
)

// storefrontItem is the public, buyer-facing view of one held card. It carries
// NO cost basis, profit, or margin — only what a buyer needs to see. This is the
// security boundary between the internal portfolio and the public catalog.
type storefrontItem struct {
	SKU       string `json:"sku"`
	Slug      string `json:"slug"`
	Game      string `json:"game"`
	GameLabel string `json:"gameLabel"`
	Kind      string `json:"kind,omitempty"` // "sealed" | "accessory" for manual products, empty for singles
	Number    string `json:"number"`
	Name      string `json:"name"`
	Set       string `json:"set"`
	Variant   string `json:"variant,omitempty"`
	Condition string `json:"condition,omitempty"`
	GTIN      string `json:"gtin,omitempty"`
	Qty       int    `json:"qty"`
	ProductID int    `json:"productID,omitempty"`
	ImageURL  string `json:"imageURL,omitempty"`
	// NoArt tells the site to show the placeholder instead of asking /img for
	// art: the automatic art of this card is another variant (NoAutoArt).
	NoArt   bool    `json:"noArt,omitempty"`
	AskBRL  float64 `json:"askBRL"`
	AskUSD  float64 `json:"askUSD,omitempty"`
	CardBRL float64 `json:"cardBRL,omitempty"`
	// WasBRL and Promo are set only while a price action runs (price_actions.go):
	// the panel Pix price, struck through on the site, and the action's seal.
	WasBRL    float64 `json:"wasBRL,omitempty"`
	Promo     string  `json:"promo,omitempty"`
	ShipsFrom string  `json:"shipsFrom,omitempty"`
	Featured  bool    `json:"featured,omitempty"`
	AddedAt   string  `json:"addedAt,omitempty"`
	// SiteChangedAt (RFC3339) é a última mudança que o site mostra (G1024): a
	// gravação do lote ou o fim de uma ação de preço já vencida. Vazio, não vai.
	SiteChangedAt string `json:"siteChangedAt,omitempty"`
	// FormerSlugs são os slugs que o item já teve na vitrine (G1035): o site
	// leva a URL antiga à atual com 301. Vazio, não vai.
	FormerSlugs []string `json:"formerSlugs,omitempty"`
}

type storefrontResponse struct {
	FXRate float64 `json:"fxRate"`
	Count  int     `json:"count"`
	// ArtVersion changes whenever any game's image cache is rewritten, so the
	// storefront can stamp its proxied art URLs and drop its day-long copies of
	// an image the moment a corrected one lands.
	ArtVersion string           `json:"artVersion"`
	Items      []storefrontItem `json:"items"`
	SoldOut    []storefrontItem `json:"soldOut"`
	Kits       []storefrontKit  `json:"kits"`
	// FreeShippingMinBRL is the products total from which the cheapest option is free; 0 when
	// there is no free shipping. The site shows the rule only when it is on here.
	FreeShippingMinBRL float64 `json:"freeShippingMinBRL,omitempty"`
	// FreeShippingSKU and FreeShippingQty are the other free shipping rule: this many
	// units of this SKU in the cart, whatever the total. Empty when the checkout
	// quotes no freight or the rule is off (FREE_SHIPPING_BOOSTER_QTY unset, lote 165).
	FreeShippingSKU string `json:"freeShippingSKU,omitempty"`
	FreeShippingQty int    `json:"freeShippingQty,omitempty"`
	PixInSite       bool   `json:"pixInSite,omitempty"`
	// CardInSite says the card is paid on the site itself, so the checkout does
	// not announce a Mercado Pago page that will not open.
	CardInSite bool `json:"cardInSite,omitempty"`
}

type storefrontKit struct {
	SKU     string  `json:"sku"`
	BaseSKU string  `json:"baseSKU"`
	Units   int     `json:"units"`
	AskBRL  float64 `json:"askBRL"`
	CardBRL float64 `json:"cardBRL,omitempty"`
}

func storefrontKits(listed []kits.Kit, inStock []storefrontItem) []storefrontKit {
	out := make([]storefrontKit, 0, len(listed))
	stock := make(map[string]int, len(inStock))
	for _, it := range inStock {
		stock[it.SKU] += it.Qty
	}
	for _, k := range listed {
		if stock[k.BaseSKU] < k.Units || pricing.Incoherent(k.AskBRL, k.CardBRL) {
			continue
		}
		item := storefrontKit{SKU: k.SKU(), BaseSKU: k.BaseSKU, Units: k.Units, AskBRL: round2(k.AskBRL)}
		if card := k.CardPrice(); card > 0 {
			item.CardBRL = round2(card)
		}
		out = append(out, item)
	}
	return out
}

// Accessories are stocked for no game in particular, so the catalog publishes
// them under a neutral id instead of whichever game's ledger they used to sit in.
const (
	accessoryGameID    = "acessorios"
	accessoryGameLabel = "Acessórios"
)

// handleStorefront returns every listed, in-stock holding across all games plus
// the shared accessories, stripped of cost/profit, for the public catalog site.
func (s *Server) handleStorefront(w http.ResponseWriter, r *http.Request) {
	resp := storefrontResponse{Items: []storefrontItem{}, SoldOut: []storefrontItem{}}
	if s.Checkout.Quoter != nil && s.Checkout.FromCEP != "" {
		resp.FreeShippingMinBRL = s.Checkout.FreeShippingMin
		if q := s.Checkout.FreeShippingBoosterQty; q > 0 {
			resp.FreeShippingSKU, resp.FreeShippingQty = freeShippingSKU, q
		}
	}
	_, resp.PixInSite = s.pixGateway()
	_, resp.CardInSite = s.cardGateway()
	var sold []storefrontItem
	fx := s.storefrontFX()
	resp.FXRate = fx
	var artVersion int64
	reserved := map[string]int{}
	if s.Checkout.Orders != nil {
		held, err := s.Checkout.Orders.Reserved(time.Now())
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		reserved, err = s.packClaims(held)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
	}
	for _, id := range s.orderedGameIDs() {
		gs := s.games[id]
		if gs.Cardimg != nil {
			if v := gs.Cardimg.Version(); v > artVersion {
				artVersion = v
			}
		}
		if gs.Trades == nil {
			continue
		}
		all, err := gs.Trades.List()
		if err != nil {
			// A 200 without this game took it off the feed, the sitemap and
			// every list on the site, and the cart read its items as sold out.
			// 503 makes the site retry and keep its last good copy (G1216).
			log.Printf("storefront: estoque de %s ilegível: %v", gs.Game.ID, err)
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "storefront temporarily unavailable", http.StatusServiceUnavailable)
			return
		}
		panel := panelPrices(gs.Game.ID, all)
		all, _, err = s.expandStock(gs.Game.ID, all)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		lookup, _ := s.priceLookup(gs)
		now := priceActionNow()
		for _, t := range all {
			s.logHiddenPrice(gs.Game.ID, t)
			if item, ok := storefrontItemFor(t, gs.Game.ID, gs.Game.Name, fx, lookup); ok {
				resp.Items = append(resp.Items, withActionSeal(item, panel, now))
			}
			if item, ok := soldOutItemFor(t, gs.Game.ID, gs.Game.Name, fx, lookup); ok {
				sold = append(sold, item)
			}
		}
	}
	if s.accessories != nil {
		all, err := s.accessories.List()
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		for _, t := range all {
			s.logHiddenPrice(accessoryGameID, t)
			if item, ok := storefrontItemFor(t, accessoryGameID, accessoryGameLabel, fx, nil); ok {
				resp.Items = append(resp.Items, item)
			}
			if item, ok := soldOutItemFor(t, accessoryGameID, accessoryGameLabel, fx, nil); ok {
				sold = append(sold, item)
			}
		}
	}
	var drained []storefrontItem
	resp.Items, drained = subtractReserved(resp.Items, reserved)
	sold = append(drained, sold...)
	resp.SoldOut = soldOutOnly(resp.Items, sold)
	listed, err := s.listedKits()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	resp.Kits = storefrontKits(listed, resp.Items)
	base := publicBase(r)
	for _, list := range [][]storefrontItem{resp.Items, resp.SoldOut} {
		for i := range list {
			if strings.HasPrefix(list[i].ImageURL, "/") {
				list[i].ImageURL = base + list[i].ImageURL
			}
		}
	}
	resp.ArtVersion = strconv.FormatInt(artVersion, 10)
	resp.Count = len(resp.Items)
	writeJSON(w, resp)
}

// storefrontItemFor maps one holding to its public catalog entry. It reports
// false for anything the buyer must not see: sold, unlisted, without an asking
// price, or with a Pix price that cannot be right next to its card price.
func storefrontItemFor(t trades.Trade, gameID, gameLabel string, fx float64, lookup trades.PriceLookup) (storefrontItem, bool) {
	if t.Status != "holding" || !t.Listed || t.AskBRL <= 0 || pricing.Incoherent(t.AskBRL, t.CardBRL) {
		return storefrontItem{}, false
	}
	qty := t.Qty
	if qty <= 0 {
		qty = 1
	}
	return publicItem(t, gameID, gameLabel, qty, fx, lookup), true
}

// logHiddenPrice says, once per price, which listed holding the price check is
// keeping off the site, so no product disappears in silence.
func (s *Server) logHiddenPrice(gameID string, t trades.Trade) {
	if s.Checkout.Log == nil || t.Status != "holding" || !t.Listed || t.AskBRL <= 0 || !pricing.Incoherent(t.AskBRL, t.CardBRL) {
		return
	}
	key := fmt.Sprintf("%s|%.2f|%.2f", t.ID, t.AskBRL, t.CardBRL)
	if _, seen := s.hiddenPrices.LoadOrStore(key, true); seen {
		return
	}
	s.Checkout.Log.Printf("PRECO fora da venda: %s (Pix R$ %.2f, cartão R$ %.2f): Pix menor que a metade do cartão", trades.SKU(gameID, t), t.AskBRL, t.CardBRL)
}

func soldOutItemFor(t trades.Trade, gameID, gameLabel string, fx float64, lookup trades.PriceLookup) (storefrontItem, bool) {
	if t.Status != "sold" || !t.Listed || t.AskBRL <= 0 {
		return storefrontItem{}, false
	}
	// G1195: lote vendido antes do G1024 (24/12) não tem SiteChangedAt. A venda
	// é a mudança que o site mostrou (o item esgotou), então vale o dia dela.
	if t.SiteChangedAt.IsZero() {
		t.SiteChangedAt = saleMidnight(t.SellDate)
	}
	return publicItem(t, gameID, gameLabel, 0, fx, lookup), true
}

// saleMidnight é a meia-noite de São Paulo do dia da venda (AAAA-MM-DD), uma
// data fixa (o saleDay do metaevents cai em "agora" antes do meio-dia, e o
// sitemap não pode mudar a cada leitura). Vazio ou quebrado fica sem data.
func saleMidnight(sellDate string) time.Time {
	at, err := time.ParseInLocation("2006-01-02", sellDate, saoPaulo)
	if err != nil {
		return time.Time{}
	}
	return at
}

// newerSiteChange é a mais nova de duas datas RFC3339; vazia ou quebrada perde.
func newerSiteChange(a, b string) string {
	ta, errA := time.Parse(time.RFC3339, a)
	tb, errB := time.Parse(time.RFC3339, b)
	if errB != nil {
		if errA != nil {
			return ""
		}
		return a
	}
	if errA != nil || tb.After(ta) {
		return b
	}
	return a
}

func soldOutOnly(inStock, sold []storefrontItem) []storefrontItem {
	seen := make(map[string]bool, len(inStock)+len(sold))
	for _, it := range inStock {
		seen[it.SKU] = true
	}
	out := make([]storefrontItem, 0, len(sold))
	// G1195: o SKU fica com o primeiro lote vendido, mas com a mudança no site
	// mais nova entre todos os lotes vendidos dele (a última venda é quando esgotou).
	at := make(map[string]int, len(sold))
	for _, it := range sold {
		if i, ok := at[it.SKU]; ok {
			out[i].SiteChangedAt = newerSiteChange(out[i].SiteChangedAt, it.SiteChangedAt)
			continue
		}
		if seen[it.SKU] {
			continue
		}
		seen[it.SKU] = true
		at[it.SKU] = len(out)
		it.Qty = 0
		out = append(out, it)
	}
	return out
}

func publicItem(t trades.Trade, gameID, gameLabel string, qty int, fx float64, lookup trades.PriceLookup) storefrontItem {
	item := storefrontItem{
		SKU:       trades.SKU(gameID, t),
		Slug:      trades.Slug(gameID, t),
		Game:      gameID,
		GameLabel: gameLabel,
		Kind:      t.Kind,
		Number:    t.Number,
		Name:      t.Name,
		Set:       t.Set,
		Variant:   t.Variant,
		Condition: t.Condition,
		GTIN:      t.GTIN,
		Qty:       qty,
		AskBRL:    round2(t.AskBRL),
		ShipsFrom: t.ShipsFrom,
		Featured:  t.Featured,
		// O slug antigo (G1035) leva o jogo de antes: o site redireciona dele.
		FormerSlugs: t.FormerSlugs,
	}
	// The card price the checkout charges (pricing.Card): at least Pix × 1,10,
	// for every product, so the site never shows the card at the Pix price.
	if card := pricing.Card(t.AskBRL, t.CardBRL); card > 0 {
		item.CardBRL = round2(card)
	}
	if !t.CreatedAt.IsZero() {
		item.AddedAt = t.CreatedAt.UTC().Format(time.RFC3339)
	}
	if at := siteChangedAt(item.SKU, t.SiteChangedAt, priceActionNow()); !at.IsZero() {
		item.SiteChangedAt = at.UTC().Format(time.RFC3339)
	}
	// A seller-supplied image wins over everything (the only art for products
	// without TCG data, e.g. sealed starters). Otherwise the catalog resolves art
	// through /api/card-image, which tries the TCGplayer product art first and
	// falls back to the Liga page image when that print has none — the same chain
	// the dashboard uses. The product id only names the print; it is never turned
	// into a bare CDN url here, because a 404 there would leave a broken image
	// with nothing behind it.
	if t.ImageURL != "" {
		item.ImageURL = t.ImageURL
	} else if t.Kind == "" && NoAutoArt(item.SKU) {
		item.NoArt = true
	} else if t.Kind == "" && lookup != nil {
		if _, url, ok := lookup(t.Number, t.Name, t.Set); ok {
			item.ProductID = productIDFromURL(url)
		}
	}
	if fx > 0 {
		item.AskUSD = round2(t.AskBRL * fx)
	}
	return item
}

func subtractReserved(items []storefrontItem, reserved map[string]int) ([]storefrontItem, []storefrontItem) {
	out := items[:0]
	var drained []storefrontItem
	for _, it := range items {
		if held := reserved[it.SKU]; held > 0 {
			take := held
			if take > it.Qty {
				take = it.Qty
			}
			it.Qty -= take
			reserved[it.SKU] = held - take
		}
		if it.Qty <= 0 {
			drained = append(drained, it)
			continue
		}
		out = append(out, it)
	}
	return out, drained
}

// storefrontFX returns a single USD-per-BRL rate (from the first deals-enabled
// game's snapshot) used to display USD asking prices for every game, so a BR-only
// game's prices convert with the same rate rather than its placeholder fx of 1.
func (s *Server) storefrontFX() float64 {
	for _, id := range s.orderedGameIDs() {
		gs := s.games[id]
		if gs.Deals == nil {
			continue
		}
		if fx := gs.Deals.Snapshot().FXRate; fx > 0 {
			return fx
		}
	}
	return 0
}

type listingInput struct {
	ID        string   `json:"id"`
	AskBRL    float64  `json:"askBRL"`
	Listed    bool     `json:"listed"`
	ImageURL  string   `json:"imageURL"`
	Featured  bool     `json:"featured"`
	CardBRL   *float64 `json:"cardBRL"`
	ShipsFrom *string  `json:"shipsFrom"`
}

// handleTradesListings sets storefront state (asking price + listed flag) on one
// or more holdings of the active game in a single write. Used by the Estoque tab
// for both single-card edits and bulk "list all / suggest prices" actions.
func (s *Server) handleTradesListings(w http.ResponseWriter, r *http.Request) {
	gs := s.stackFor(r.URL.Query())
	if gs.Trades == nil {
		http.Error(w, "trades store unavailable", http.StatusServiceUnavailable)
		return
	}
	var in struct {
		Items []listingInput `json:"items"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	changes := make(map[string]trades.Trade, len(in.Items))
	for _, it := range in.Items {
		next := trades.Trade{AskBRL: it.AskBRL}
		if it.CardBRL != nil {
			next.CardBRL = *it.CardBRL
		}
		changes[it.ID] = next
	}
	if refused, err := s.refuseNegativeWrite(gs, changes); refused != nil {
		http.Error(w, refused.Error(), http.StatusBadRequest)
		return
	} else if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	updates := make(map[string]trades.Listing, len(in.Items))
	for _, it := range in.Items {
		if it.ID == "" {
			continue
		}
		ask := it.AskBRL
		if ask < 0 {
			ask = 0
		}
		listing := trades.Listing{AskBRL: ask, Listed: it.Listed, ImageURL: strings.TrimSpace(it.ImageURL), Featured: it.Featured}
		if it.CardBRL != nil {
			card := math.Max(*it.CardBRL, 0)
			listing.CardBRL = &card
		}
		if it.ShipsFrom != nil {
			date := strings.TrimSpace(*it.ShipsFrom)
			if date != "" {
				if _, err := time.Parse(time.DateOnly, date); err != nil {
					http.Error(w, "shipsFrom must be YYYY-MM-DD", http.StatusBadRequest)
					return
				}
			}
			listing.ShipsFrom = &date
		}
		updates[it.ID] = listing
	}
	// The Estoque tab saves the game's cards and the shared accessories in one
	// batch, so the write goes to both ledgers; each ignores the ids it doesn't own.
	refused := []string{}
	updated := 0
	for _, st := range s.ledgersFor(gs) {
		held, err := st.List()
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		for _, t := range held {
			// A save that also sends the card price comes from someone who looked at
			// both; a batch that only sends the Pix one may be a raw-card reprice.
			if u, ok := updates[t.ID]; ok && u.CardBRL == nil && rawPriceOnSlab(t, u.AskBRL) {
				delete(updates, t.ID)
				refused = append(refused, t.ID)
			}
		}
		n, err := st.SetListings(updates)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		updated += n
	}
	writeListingsResult(w, updated, refused)
}

// rawPriceOnSlab reports a price for a graded slab so far below its current
// asking price that it must be the raw card's: on 01/12/2026 the Liga reprice put
// R$ 429,99 on a R$ 3.100 slab. Zero (no price, or off the Liga) is always fine.
func rawPriceOnSlab(t trades.Trade, price float64) bool {
	return price > 0 && trades.IsGraded(t.Condition) && price < t.AskBRL/2
}

// writeListingsResult answers how many holdings changed and, when there are any,
// the ids left untouched because of rawPriceOnSlab.
func writeListingsResult(w http.ResponseWriter, updated int, refused []string) {
	out := map[string]any{"updated": updated}
	if len(refused) > 0 {
		out["refused"] = refused
		out["message"] = "preço de carta crua não grava em carta graduada"
	}
	writeJSON(w, out)
}

type ligaInput struct {
	ID       string  `json:"id"`
	Listed   bool    `json:"ligaListed"`
	Qty      int     `json:"ligaQty"`
	PriceBRL float64 `json:"ligaPriceBRL"`
}

// handleTradesLiga records which holdings are registered on the LigaMagic store.
// Kept apart from handleTradesListings so marking the flag can never overwrite an
// asking price: the two screens write different columns of the same ledger.
func (s *Server) handleTradesLiga(w http.ResponseWriter, r *http.Request) {
	gs := s.stackFor(r.URL.Query())
	if gs.Trades == nil {
		http.Error(w, "trades store unavailable", http.StatusServiceUnavailable)
		return
	}
	var in struct {
		Items []ligaInput `json:"items"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	changes := make(map[string]trades.Trade, len(in.Items))
	for _, it := range in.Items {
		changes[it.ID] = trades.Trade{LigaQty: it.Qty, LigaPriceBRL: it.PriceBRL}
	}
	if refused, err := s.refuseNegativeWrite(gs, changes); refused != nil {
		http.Error(w, refused.Error(), http.StatusBadRequest)
		return
	} else if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	updates := make(map[string]trades.LigaState, len(in.Items))
	for _, it := range in.Items {
		if it.ID == "" {
			continue
		}
		qty := it.Qty
		if qty < 0 {
			qty = 0
		}
		price := it.PriceBRL
		if price < 0 {
			price = 0
		}
		updates[it.ID] = trades.LigaState{Listed: it.Listed, Qty: qty, PriceBRL: price}
	}
	// Same batching as the listings write: cards and the shared accessories ledger
	// are saved together, and each store ignores the ids it doesn't own.
	refused := []string{}
	updated := 0
	for _, st := range s.ledgersFor(gs) {
		held, err := st.List()
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		for _, t := range held {
			if u, ok := updates[t.ID]; ok && rawPriceOnSlab(t, u.PriceBRL) {
				delete(updates, t.ID)
				refused = append(refused, t.ID)
			}
		}
		n, err := st.SetLigaState(updates)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		updated += n
	}
	writeListingsResult(w, updated, refused)
}

var productIDRe = regexp.MustCompile(`/product/(\d+)`)

// productIDFromURL pulls the TCGplayer product id out of a tcgUrl
// (".../product/696052"), so storefront art can use the exact per-variant image.
func productIDFromURL(url string) int {
	m := productIDRe.FindStringSubmatch(url)
	if m == nil {
		return 0
	}
	id, err := strconv.Atoi(m[1])
	if err != nil {
		return 0
	}
	return id
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}
