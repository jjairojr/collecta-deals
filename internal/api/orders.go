package api

import (
	"bytes"
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"opdeals/internal/collecta"
	"opdeals/internal/game"
	"opdeals/internal/kits"
	"opdeals/internal/logx"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/pricing"
	"opdeals/internal/promos"
	"opdeals/internal/shipping"
	"opdeals/internal/trades"
)

type Checkout struct {
	Orders          *orders.Store
	Gateway         mercadopago.Gateway
	Quoter          shipping.Quoter
	Coupons         collecta.Client
	Promos          *promos.Store
	StorefrontToken string
	WebhookSecret   string
	SiteURL         string
	APIURL          string
	FromCEP         string
	FreeShippingMin float64
	// FreeShippingBoosterQty liga o frete grátis por quantidade do booster da regra
	// (FREE_SHIPPING_BOOSTER_QTY); 0 deixa a regra desligada, o padrão desde o lote 165.
	FreeShippingBoosterQty int
	// CardPublicKey (MP_PUBLIC_KEY) e CardInSite (MP_CARTAO_NO_SITE) ligam o
	// cartão pago no próprio site; veja cardpay.go.
	CardPublicKey string
	CardInSite    bool
	PixInSite     bool
	Log           *logx.Logger
}

const (
	maxLineQty = 99 // o mesmo teto do site (storefront/lib/cart-add.ts, MAX_LINE_QTY)
	// Até 6x sem juros no cartão, em todos os pedidos (decisão do Jairo, 27/11:
	// "a partir de 6x cobramos taxa da maquininha"). Pix é sempre 1x.
	maxInstallments        = 6
	cardPricedInstallments = maxInstallments
	maxDeviceIDLen         = 512
)

var (
	emailRe  = regexp.MustCompile(`^[^@\s]+@[^@\s]+\.[^@\s]+$`)
	nonDigit = regexp.MustCompile(`\D`)
	saoPaulo = mustLocation("America/Sao_Paulo")
)

func mustLocation(name string) *time.Location {
	loc, err := time.LoadLocation(name)
	if err != nil {
		return time.UTC
	}
	return loc
}

type orderLineInput struct {
	SKU       string `json:"sku"`
	Qty       int    `json:"qty"`
	UnitCents int64  `json:"unitCents"`
	CardCents int64  `json:"cardCents"`
}

type orderCreateInput struct {
	Lines    []orderLineInput `json:"lines"`
	Buyer    orders.Buyer     `json:"buyer"`
	Address  orders.Address   `json:"address"`
	Shipping struct {
		ServiceID int     `json:"serviceID"`
		PriceBRL  float64 `json:"priceBRL"`
		JoinOrder int     `json:"joinOrder"`
	} `json:"shipping"`
	BackURLBase    string   `json:"backURLBase"`
	CollectaUserID string   `json:"collectaUserId"`
	CouponIDs      []string `json:"couponIds"`
	PromoCode      string   `json:"promoCode"`
	MarketingOptIn bool     `json:"marketingOptIn"`
	MarketingText  string   `json:"marketingText"` // versão do texto da caixa (internal/consent)
	PaymentMethod  string   `json:"paymentMethod"`
	DeviceID       string   `json:"deviceId"`
	// Ads vem do site (navegador e cookies do Pixel), para a Conversions API.
	Ads *orders.AdsContext `json:"ads"`
	// Origin vem do cookie collecta_origem do site: de onde veio a visita.
	Origin *orders.Origin `json:"origin"`
	// PromoSKUs são as linhas que o site mostrou com o desconto de um cupom de
	// novidades. Se a conta do servidor mudou (uma novidade venceu), o pedido não
	// sai: o site mostra o total novo antes (lote 177).
	PromoSKUs *[]string `json:"promoSkus"`
}

type skuEntry struct {
	game   string
	trades []trades.Trade
	lookup trades.PriceLookup
	kit    *kits.Kit
}

func (e skuEntry) units() int {
	if e.kit != nil {
		return e.kit.Units
	}
	return 1
}

func (e skuEntry) prices() (float64, float64) {
	if e.kit != nil {
		return e.kit.AskBRL, e.kit.CardPrice()
	}
	pix, _ := orders.UnitPrice(e.trades)
	card, _ := orders.CardUnitPrice(e.trades)
	return pix, card
}

func (e skuEntry) cardPriced() bool {
	if e.kit != nil {
		return e.kit.CardPrice() > e.kit.AskBRL
	}
	return orders.HasCardPrice(e.trades)
}

func kitName(name string, units int) string {
	return fmt.Sprintf("%s · Kit %d un", name, units)
}

type skuIndex map[string]skuEntry

func (s *Server) buildSKUIndex() (skuIndex, error) {
	idx := make(skuIndex)
	add := func(gameID string, all []trades.Trade, lookup trades.PriceLookup) {
		for _, t := range all {
			if t.Status != "holding" || !t.Listed || t.AskBRL <= 0 || pricing.Incoherent(t.AskBRL, t.CardBRL) {
				continue
			}
			key := trades.SKU(gameID, t)
			e := idx[key]
			e.game = gameID
			e.lookup = lookup
			e.trades = append(e.trades, t)
			idx[key] = e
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
		all, _, err = s.expandStock(gs.Game.ID, all)
		if err != nil {
			return nil, err
		}
		lookup, _ := s.priceLookup(gs)
		add(gs.Game.ID, all, lookup)
	}
	if s.accessories != nil {
		all, err := s.accessories.List()
		if err != nil {
			return nil, err
		}
		add(accessoryGameID, all, nil)
	}
	listed, err := s.listedKits()
	if err != nil {
		return nil, err
	}
	for i := range listed {
		k := listed[i]
		base, ok := idx[k.BaseSKU]
		if !ok {
			continue
		}
		base.kit = &k
		idx[k.SKU()] = base
	}
	return idx, nil
}

func (s *Server) listedKits() ([]kits.Kit, error) {
	if s.Kits == nil {
		return nil, nil
	}
	all, err := s.Kits.List()
	if err != nil {
		return nil, err
	}
	out := make([]kits.Kit, 0, len(all))
	for _, k := range all {
		if k.Listed && k.AskBRL > 0 && pricing.Incoherent(k.AskBRL, k.CardBRL) {
			s.logHiddenKitPrice(k)
			continue
		}
		if k.Listed && k.AskBRL > 0 && kitOnSale(k, priceActionNow()) {
			out = append(out, k)
		}
	}
	return out, nil
}

// logHiddenKitPrice notes once per kit and price pair that a kit left the site
// and the checkout because its Pix is below half its card price, the same rule
// and the same line as a unit in logHiddenPrice.
func (s *Server) logHiddenKitPrice(k kits.Kit) {
	if s.Checkout.Log == nil {
		return
	}
	key := fmt.Sprintf("kit|%s|%.2f|%.2f", k.SKU(), k.AskBRL, k.CardBRL)
	if _, seen := s.hiddenPrices.LoadOrStore(key, true); seen {
		return
	}
	s.Checkout.Log.Printf("PRECO fora da venda: %s (Pix R$ %.2f, cartão R$ %.2f): Pix menor que a metade do cartão", k.SKU(), k.AskBRL, k.CardBRL)
}

const cardImagePath = "/api/card-image?"

// One Piece is registered on the Liga first and imported from there, so each
// holding carries the art of its exact listing. A number-based guess can land on
// another print of the same number (a base Nami shown as the SP), so these games
// show the listing's art or none.
func listingArtOnly(gameID string) bool {
	return gameID == game.OnePiece().ID
}

func lineImage(ts []trades.Trade, gameID string, lookup trades.PriceLookup) string {
	for _, t := range ts {
		if t.ImageURL != "" {
			return t.ImageURL
		}
	}
	if len(ts) == 0 || listingArtOnly(gameID) {
		return ""
	}
	t := ts[0]
	if t.Kind != "" || t.Number == "" {
		return ""
	}
	q := url.Values{}
	q.Set("game", gameID)
	q.Set("set", t.Set)
	q.Set("number", t.Number)
	if lookup != nil {
		if _, u, ok := lookup(t.Number, t.Name, t.Set); ok {
			if id := productIDFromURL(u); id > 0 {
				q.Set("productID", strconv.Itoa(id))
			}
		}
	}
	return cardImagePath + q.Encode()
}

func legacyLineImage(l orders.Line) string {
	if l.ImageURL != "" {
		return l.ImageURL
	}
	if l.Kind != "single" || l.Game == accessoryGameID || listingArtOnly(l.Game) {
		return ""
	}
	parts := strings.Split(l.Meta, " · ")
	if len(parts) < 2 {
		return ""
	}
	q := url.Values{}
	q.Set("game", l.Game)
	q.Set("set", parts[0])
	q.Set("number", parts[1])
	return cardImagePath + q.Encode()
}

// listingArt maps each listing-art-only SKU to the art its ledger rows carry,
// sold rows included, so an order keeps showing the art of what was bought.
func (s *Server) listingArt() map[string]string {
	art := make(map[string]string)
	for id, gs := range s.games {
		if !listingArtOnly(id) || gs.Trades == nil {
			continue
		}
		all, err := gs.Trades.List()
		if err != nil {
			continue
		}
		for _, t := range all {
			key := trades.SKU(id, t)
			if _, ok := art[key]; !ok && t.ImageURL != "" {
				art[key] = t.ImageURL
			}
		}
	}
	return art
}

// orderLineImage replaces the number-based guess older orders stored for a
// listing-art-only game with the listing's own art. A card on the no-auto-art
// list never shows the number-based guess, only a photo someone saved.
func orderLineImage(l orders.Line, art map[string]string) string {
	img := savedOrderLineImage(l, art)
	if NoAutoArt(l.SKU) && strings.HasPrefix(img, cardImagePath) {
		return ""
	}
	return img
}

func savedOrderLineImage(l orders.Line, art map[string]string) string {
	if !listingArtOnly(l.Game) {
		return legacyLineImage(l)
	}
	if l.ImageURL != "" && !strings.HasPrefix(l.ImageURL, cardImagePath) {
		return l.ImageURL
	}
	return art[l.SKU]
}

func storefrontImage(raw string) string {
	if strings.HasPrefix(raw, cardImagePath) {
		return "/img?" + strings.TrimPrefix(raw, cardImagePath)
	}
	return raw
}

func (s *Server) ledgerForGame(game string) *trades.Store {
	if game == accessoryGameID {
		return s.accessories
	}
	if gs, ok := s.games[game]; ok {
		return gs.Trades
	}
	return nil
}

// lineMeta describes the product to the customer. Only a card has a number of its own:
// in sealed products and accessories that field holds an internal Liga code.
func lineMeta(t trades.Trade) string {
	number := t.Number
	if t.Kind != "" && t.Kind != trades.KindSingle {
		number = ""
	}
	parts := make([]string, 0, 4)
	for _, p := range []string{t.Set, number, t.Variant, t.Condition} {
		if p != "" && p != "SEALED" && p != "ACESSORIO" {
			parts = append(parts, p)
		}
	}
	return strings.Join(parts, " · ")
}

type lineProblem struct {
	SKU       string `json:"sku"`
	UnitCents int64  `json:"unitCents,omitempty"`
	CardCents int64  `json:"cardCents,omitempty"`
	Available int    `json:"available"`
}

type resolveResult struct {
	lines []orders.Line
	// pixBRL is the total of lines at the Pix price, whatever the payment method.
	pixBRL     float64
	priceDiffs []lineProblem
	shortages  []lineProblem
}

func resolveLines(in []orderLineInput, idx skuIndex, reserved map[string]int, method orders.PaymentMethod) (resolveResult, error) {
	var res resolveResult
	if len(in) == 0 {
		return res, errors.New("carrinho vazio")
	}
	seen := make(map[string]bool, len(in))
	used := make(map[string]int, len(in))
	for _, l := range in {
		if l.SKU == "" || seen[l.SKU] {
			return res, errors.New("item repetido ou sem sku")
		}
		seen[l.SKU] = true
		if l.Qty <= 0 || l.Qty > maxLineQty {
			return res, fmt.Errorf("quantidade inválida para %s", l.SKU)
		}
		e, ok := idx[l.SKU]
		if !ok {
			res.shortages = append(res.shortages, lineProblem{SKU: l.SKU})
			continue
		}
		pix, card := e.prices()
		pixCents := cents(pix)
		cardCents := cents(card)
		// O site manda o cartão mesmo no Pix. Pedido Pix cobra só o Pix, então o
		// cartão enviado não barra o pedido (G466). Sem método, segue conferido.
		checkCard := method == orders.PaymentCard || (method == orders.PaymentAny && l.CardCents != 0)
		if pixCents != l.UnitCents || (checkCard && cardCents != l.CardCents) {
			res.priceDiffs = append(res.priceDiffs, lineProblem{SKU: l.SKU, UnitCents: pixCents, CardCents: cardCents})
		}
		unit := pix
		if method == orders.PaymentCard {
			unit = card
		}
		eligible := orders.Eligible(e.trades)
		first := eligible[0]
		stockSKU := trades.SKU(e.game, first)
		units := e.units()
		available := (orders.Available(e.trades) - reserved[stockSKU] - used[stockSKU]) / units
		if available < l.Qty {
			if available < 0 {
				available = 0
			}
			res.shortages = append(res.shortages, lineProblem{SKU: l.SKU, Available: available})
		}
		used[stockSKU] += l.Qty * units
		kind := first.Kind
		if kind == "" {
			kind = "single"
		}
		line := orders.Line{
			SKU:        l.SKU,
			Game:       e.game,
			Slug:       trades.Slug(e.game, first),
			Kind:       kind,
			Name:       first.Name,
			Meta:       lineMeta(first),
			Qty:        l.Qty,
			UnitBRL:    round2(unit),
			ImageURL:   lineImage(eligible, e.game, e.lookup),
			CardPriced: e.cardPriced(),
			ShipsFrom:  orders.ShipsFrom(e.trades),
		}
		if e.kit != nil {
			line.Name = kitName(first.Name, units)
			line.Units = units
			line.StockSKU = stockSKU
		}
		res.lines = append(res.lines, line)
		res.pixBRL = round2(res.pixBRL + float64(l.Qty)*round2(pix))
	}
	return res, nil
}

func itemsTotal(lines []orders.Line) float64 {
	sum := 0.0
	for _, l := range lines {
		sum += float64(l.Qty) * l.UnitBRL
	}
	return round2(sum)
}

// Com Checkout.FreeShippingBoosterQty ou mais unidades deste booster no carrinho o
// frete sai grátis, mesmo abaixo do mínimo e com outros itens junto (lote 156). Outros
// boosters não contam. Desde 12/12 23h10 a regra fica desligada (Jairo: "frete grátis
// apenas a partir de 300", lote 165); FREE_SHIPPING_BOOSTER_QTY religa sem código.
// Ligada, o site lê o sku e a quantidade em /api/storefront.
const freeShippingSKU = "sealed|pokemon|booster coleção de 30 anos japonês|||"

// earnsFreeShipping diz se o carrinho ganha frete grátis: produtos a partir de min
// (FREE_SHIPPING_MIN_BRL), no preço do Pix em qualquer forma de pagamento, ou, com
// boosterQty > 0, boosterQty unidades do booster da regra, avulsas ou em kit.
func earnsFreeShipping(min float64, boosterQty int, pixItems float64, lines []orders.Line) bool {
	if min > 0 && pixItems >= min {
		return true
	}
	if boosterQty <= 0 {
		return false
	}
	units := 0
	for _, l := range lines {
		if l.StockKey() == freeShippingSKU {
			units += l.StockUnits()
		}
	}
	return units >= boosterQty
}

// applyFreeShipping makes one carrier free when the cart earns it (earnsFreeShipping):
// the cheapest one in the quote (Jairo, 12/12, lote 156; before it was PAC first),
// at any cart value (Jairo, 12/12, lote 163: no R$ 4.400 ceiling). It keeps the quoted price so the order records what the store pays. The other
// services stay paid.
func applyFreeShipping(services []shipping.Service, min float64, boosterQty int, pixItems float64, lines []orders.Line) {
	if !earnsFreeShipping(min, boosterQty, pixItems, lines) {
		return
	}
	free := freeService(services)
	if free < 0 || services[free].PriceBRL <= 0 {
		return
	}
	services[free].QuotedBRL = services[free].PriceBRL
	services[free].PriceBRL = 0
	sort.SliceStable(services, func(a, b int) bool { return services[a].PriceBRL < services[b].PriceBRL })
}

// freeService is the index of the cheapest service in the quote, the one the store
// pays for, or -1 when the quote is empty.
func freeService(services []shipping.Service) int {
	cheapest := -1
	for i := range services {
		if cheapest < 0 || services[i].PriceBRL < services[cheapest].PriceBRL {
			cheapest = i
		}
	}
	return cheapest
}

// quoteShipping sempre devolve retirada e juntar. carriersFailed diz que a transportadora
// não respondeu: sem ele, a falta de entrega pareceria culpa do CEP.
func (s *Server) quoteShipping(ctx context.Context, cep string, lines []orders.Line, pixItems float64) (services []shipping.Service, carriersFailed bool) {
	services = make([]shipping.Service, 0, 5)
	if cep != "" && s.Checkout.Quoter != nil && s.Checkout.FromCEP != "" {
		quoted, err := s.Checkout.Quoter.Quote(ctx, s.Checkout.FromCEP, cep, shipping.Pack(packItems(lines)))
		if err != nil {
			// G878: só a UF e a categoria. O CEP e o texto da transportadora (que pode
			// repetir o CEP) não vão ao log.
			// G940: " teste" no fim quando a chamada é do QA (withTestCall).
			s.logCheckout("frete uf=%s: %s%s", ufFromCEP(cep), carrierErrCategory(err), testCallMark(ctx))
			carriersFailed = !errors.Is(err, shipping.ErrCEP)
		}
		services = append(services, quoted...)
		applyFreeShipping(services, s.Checkout.FreeShippingMin, s.Checkout.FreeShippingBoosterQty, pixItems, lines)
	}
	return append(services, shipping.Pickup(), shipping.Join()), carriersFailed
}

// carrierServices conta os fretes de transportadora, sem retirada e juntar.
func carrierServices(services []shipping.Service) int {
	n := 0
	for _, sv := range services {
		if sv.ID > 0 {
			n++
		}
	}
	return n
}

// withServices põe os fretes na resposta; carriersFailed só entra quando é verdade.
func withServices(body map[string]any, services []shipping.Service, carriersFailed bool) map[string]any {
	body["services"] = services
	if carriersFailed {
		body["carriersFailed"] = true
	}
	return body
}

// shippingChanged é o 409 de quando o frete escolhido não fecha mais. serviceGone só
// entra quando o serviço sumiu da cotação nova (G1275): aí não foi o valor que mudou,
// e o site diz isso. Sem ele, o serviço continua e só o preço mudou. Com carriersFailed
// ele não entra: o serviço sumiu porque a transportadora não respondeu.
func shippingChanged(services []shipping.Service, carriersFailed, serviceGone bool) map[string]any {
	body := withServices(map[string]any{"error": "shipping_changed"}, services, carriersFailed)
	if serviceGone {
		body["serviceGone"] = true
	}
	return body
}

// joinOrders lê os pedidos para a busca do pedido de juntar. É variável só para o
// teste simular a falha nessa leitura, que vem depois das outras do pedido.
var joinOrders = func(st *orders.Store) ([]orders.Order, error) { return st.List() }

// joinableOrder acha o pedido pago em que o comprador quer juntar. O erro é só o da
// leitura dos pedidos (G1276): ele vira erro_interno, não "pedido não encontrado".
func (s *Server) joinableOrder(number int, buyer orders.Buyer) (orders.Order, bool, error) {
	all, err := joinOrders(s.Checkout.Orders)
	if err != nil {
		return orders.Order{}, false, err
	}
	now := time.Now()
	for _, o := range all {
		if o.Number != number {
			continue
		}
		if orders.EffectiveStatus(o, now) != orders.StatusPaid {
			return orders.Order{}, false, nil
		}
		if o.Buyer.CPF != buyer.CPF && o.Buyer.Email != buyer.Email {
			return orders.Order{}, false, nil
		}
		return o, true, nil
	}
	return orders.Order{}, false, nil
}

func (s *Server) requireStorefront(w http.ResponseWriter, r *http.Request) bool {
	token := s.Checkout.StorefrontToken
	if token == "" {
		http.Error(w, "checkout desligado", http.StatusServiceUnavailable)
		return false
	}
	if subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Storefront-Token")), []byte(token)) != 1 {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return false
	}
	return true
}

func (s *Server) requireAdmin(w http.ResponseWriter, r *http.Request) bool {
	if !s.isAdmin(r) {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return false
	}
	return true
}

func (s *Server) isAdmin(r *http.Request) bool {
	return s.adminToken == "" || subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Admin-Token")), []byte(s.adminToken)) == 1
}

func writeError(w http.ResponseWriter, status int, body map[string]any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(body); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
	}
}

func (s *Server) handleShippingQuote(w http.ResponseWriter, r *http.Request) {
	if !s.requireStorefront(w, r) {
		return
	}
	var in struct {
		CEP           string           `json:"cep"`
		Lines         []orderLineInput `json:"lines"`
		PaymentMethod string           `json:"paymentMethod"`
		// CollectaUserID é a conta logada: com o cofre ligado, ela recebe "Guardar no meu
		// cofre" (lote 258).
		CollectaUserID string `json:"collectaUserId"`
		// OwnOrderID é o pedido aberto deste navegador (G1431): a reserva dele não conta
		// contra a própria cotação. Número que não é de pedido nenhum não tira nada.
		OwnOrderID string `json:"ownOrderId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}
	cep := digits(in.CEP)
	if cep != "" && len(cep) != 8 {
		writeError(w, http.StatusBadRequest, map[string]any{"error": "cep inválido"})
		return
	}
	idx, err := s.buildSKUIndex()
	if err != nil {
		// G1188: como o pedido (internalOrderError), o erro vai ao log e o corpo só diz
		// erro_interno, sem o texto do sistema.
		s.logCheckout("cotar frete, estoque: %v", err)
		writeError(w, http.StatusInternalServerError, map[string]any{"error": errInternal})
		return
	}
	method, ok := orders.ParsePaymentMethod(in.PaymentMethod)
	if !ok {
		writeError(w, http.StatusBadRequest, map[string]any{"error": "forma de pagamento inválida"})
		return
	}
	// G1431: a cotação desconta o que os pedidos abertos de outros clientes reservam, como o
	// pedido vai fazer. As tentativas do próprio cliente não contam, porque o pedido novo
	// as troca.
	own := strings.TrimSpace(in.OwnOrderID)
	userID := strings.TrimSpace(in.CollectaUserID)
	claims, err := s.reservedClaims(func(o orders.Order) bool {
		return ((own != "" && o.ID == own) || (userID != "" && o.CollectaUserID == userID)) && !cardMayCharge(o.MP) && o.VaultShip == nil
	})
	if err != nil {
		s.logCheckout("cotar frete, reservas: %v", err)
		writeError(w, http.StatusInternalServerError, map[string]any{"error": errInternal})
		return
	}
	res, err := resolveLines(in.Lines, idx, claims, method)
	if err != nil {
		writeError(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}
	if len(res.lines) == 0 {
		writeError(w, http.StatusConflict, map[string]any{"error": "out_of_stock", "lines": res.shortages})
		return
	}
	ctx := withTestCall(r)
	started := time.Now()
	services, carriersFailed := s.quoteShipping(ctx, cep, res.lines, res.pixBRL)
	// G1279: 1 linha por cotação, com a UF, quantos fretes de transportadora vieram e
	// quanto levou. Sem CEP (G878).
	s.logCheckout("cotação uf=%s: %d serviços em %d ms%s", ufFromCEP(cep), carrierServices(services), time.Since(started).Milliseconds(), testCallMark(ctx))
	services = s.withVault(services, in.CollectaUserID, res.lines, res.pixBRL)
	body := map[string]any{}
	if len(res.shortages) > 0 {
		// G1277: as faltas vão junto, no mesmo formato do 409 out_of_stock do pedido, para o
		// site cortar a quantidade já na cotação. O frete continua cotado como antes.
		body["lines"] = res.shortages
	}
	writeJSON(w, withServices(body, services, carriersFailed))
}

func (s *Server) handleOrderCreate(w http.ResponseWriter, r *http.Request) {
	if !s.requireStorefront(w, r) {
		return
	}
	if s.Checkout.Gateway == nil {
		writeError(w, http.StatusServiceUnavailable, map[string]any{"error": errCheckoutUnavailable})
		return
	}
	var in orderCreateInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}
	method, ok := orders.ParsePaymentMethod(in.PaymentMethod)
	if !ok {
		writeError(w, http.StatusBadRequest, map[string]any{"error": "forma de pagamento inválida"})
		return
	}
	if msg := validateBuyer(&in.Buyer); msg != "" {
		writeError(w, http.StatusBadRequest, map[string]any{"error": msg})
		return
	}
	local := in.Shipping.ServiceID < 0
	if local {
		in.Address = orders.Address{}
	} else if msg := validateAddress(&in.Address); msg != "" {
		writeError(w, http.StatusBadRequest, map[string]any{"error": msg})
		return
	}
	if strings.EqualFold(in.Address.Recipient, in.Buyer.Name) {
		in.Address.Recipient = "" // quem compra recebe: nada a mostrar
	}
	couponIDs, err := normalizeCouponIDs(in.CouponIDs)
	if err != nil {
		writeError(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}
	in.CollectaUserID = strings.TrimSpace(in.CollectaUserID)
	in.PromoCode = normalizePromoCode(in.PromoCode)
	var promoRule promos.Promo
	if in.PromoCode != "" {
		// G1440: código promocional vale sem conta. O limite por CPF fica em promoRejection.
		if len(couponIDs) > 0 {
			writeError(w, http.StatusConflict, refusalNoStacking.body())
			return
		}
		rule, ok := s.lookupPromo(in.PromoCode)
		if !ok {
			writeError(w, http.StatusConflict, refusalUnknown.body())
			return
		}
		promoRule = rule
	}
	if len(couponIDs) > 0 {
		if in.CollectaUserID == "" {
			writeError(w, http.StatusBadRequest, map[string]any{"error": "cupom exige login"})
			return
		}
		if s.Checkout.Coupons == nil {
			writeError(w, http.StatusConflict, refusalUnavailable.body())
			return
		}
	}
	idx, err := s.buildSKUIndex()
	if err != nil {
		s.internalOrderError(w, "estoque", err)
		return
	}
	// As tentativas abertas do mesmo comprador são trocadas pelo pedido novo. O pedido novo
	// já conta com o estoque delas, mas a troca só vale depois que ele chega ao comprador,
	// com a página do Mercado Pago gravada (G898). Se ele for recusado ou falhar antes,
	// elas seguem valendo, com o Pix e a reserva (G478). O pedido com cartão que ainda pode
	// cobrar fica: envio do site em aberto ou pagamento em análise, também o da página do
	// Mercado Pago (G1304). A aprovação ainda pode chegar, e ele precisa continuar valendo,
	// com o estoque reservado. Se chegar, os pedidos feitos depois saem (replaceNewer).
	replaces := func(o orders.Order) bool {
		// O frete do cofre em aberto fica: ele tem a troca própria (cofre.go).
		return (o.Buyer.CPF == in.Buyer.CPF || o.Buyer.Email == in.Buyer.Email) && !cardMayCharge(o.MP) && o.VaultShip == nil
	}
	// G1431: a prévia já desconta as reservas dos outros, como o pedido. A falta sai aqui,
	// antes da segunda cotação na transportadora.
	previewClaims, err := s.reservedClaims(replaces)
	if err != nil {
		s.internalOrderError(w, "estoque", err)
		return
	}
	preview, err := resolveLines(in.Lines, idx, previewClaims, method)
	if err != nil {
		writeError(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}
	if method == orders.PaymentAny && anyCardPriced(preview.lines) {
		method = orders.PaymentPix
	}
	if len(preview.priceDiffs) > 0 {
		writeError(w, http.StatusConflict, map[string]any{"error": "price_changed", "lines": preview.priceDiffs})
		return
	}
	if len(preview.shortages) > 0 {
		writeError(w, http.StatusConflict, map[string]any{"error": "out_of_stock", "lines": preview.shortages})
		return
	}
	// Cupom só de novidades: o Pix nunca abre com um total diferente do que o site
	// mostrou. A conta é feita uma vez aqui e vale para o pedido gravado.
	var promoSKUs []string
	if in.PromoCode != "" && promoRule.NovidadesHoras > 0 {
		eligible, err := s.promoEligible(promoRule, lineSKUs(preview.lines), time.Now())
		if err != nil {
			s.internalOrderError(w, "cupom", err)
			return
		}
		if in.PromoSKUs == nil || !sameSKUSet(*in.PromoSKUs, eligible) {
			writeError(w, http.StatusConflict, map[string]any{"error": "promo_changed", "eligibleSkus": eligible})
			return
		}
		if len(eligible) == 0 {
			writeError(w, http.StatusConflict, refusalOnlyNew.body())
			return
		}
		promoSKUs = eligible
	}
	quoteStart := time.Now()
	services, carriersFailed := s.quoteShipping(r.Context(), in.Address.CEP, preview.lines, preview.pixBRL)
	steps := orderSteps{shipping: time.Since(quoteStart)}
	services = s.withVault(services, in.CollectaUserID, preview.lines, preview.pixBRL)
	var chosen *shipping.Service
	for i := range services {
		if services[i].ID == in.Shipping.ServiceID {
			chosen = &services[i]
			break
		}
	}
	if chosen == nil || math.Abs(chosen.PriceBRL-in.Shipping.PriceBRL) > 0.5 {
		writeError(w, http.StatusConflict, shippingChanged(services, carriersFailed, chosen == nil && !carriersFailed))
		return
	}
	ship := orders.Shipping{
		ServiceID:    chosen.ID,
		ServiceName:  chosen.Name,
		Company:      chosen.Company,
		PriceBRL:     round2(chosen.PriceBRL),
		CostBRL:      round2(chosen.PriceBRL),
		DeliveryDays: chosen.DeliveryDays,
	}
	if chosen.QuotedBRL > 0 {
		ship.CostBRL = round2(chosen.QuotedBRL)
	}
	if chosen.ID == shipping.JoinServiceID {
		base, ok, err := s.joinableOrder(in.Shipping.JoinOrder, in.Buyer)
		if err != nil {
			s.internalOrderError(w, "ler pedidos", err)
			return
		}
		if !ok {
			writeError(w, http.StatusConflict, map[string]interface{}{"error": "join_not_found"})
			return
		}
		ship.JoinOrder = base.Number
		ship.Company = fmt.Sprintf("pedido #%d", base.Number)
		ship.DeliveryDays = base.Shipping.DeliveryDays
		in.Address = base.Address
	}

	site := strings.TrimRight(in.BackURLBase, "/")
	if site == "" {
		site = strings.TrimRight(s.Checkout.SiteURL, "/")
	}
	if same, ok := s.samePixOrder(orders.Order{
		Lines: preview.lines, Buyer: in.Buyer, Address: in.Address, Shipping: ship, PaymentMethod: method,
		CollectaUserID: in.CollectaUserID, MarketingOptIn: in.MarketingOptIn,
	}, in.PromoCode, couponIDs); ok && samePromoSKUs(same.Promo, promoSKUs) {
		// O Pix reaproveitado também leva o aviso do pedido com cartão sem resposta (117).
		openOrder := 0
		if all, err := s.Checkout.Orders.List(); err == nil {
			if n := openCardOrder(all, in.Buyer, time.Now()); n != same.Number {
				openOrder = n
			}
		}
		writeJSON(w, withOpenOrder(s.orderCreated(same, site), openOrder))
		return
	}

	var conflict map[string]any
	// invalid guarda o erro de pedido mal formado (400). Outro erro é do servidor (G480).
	var invalid error
	openOrder := 0
	order, previous, err := s.Checkout.Orders.CreateBeside(replaces, func(reserved map[string]int, existing []orders.Order) (orders.Order, error) {
		openOrder = openCardOrder(existing, in.Buyer, time.Now())
		idx, err := s.buildSKUIndex()
		if err != nil {
			return orders.Order{}, err
		}
		claims, err := s.packClaims(reserved)
		if err != nil {
			return orders.Order{}, err
		}
		res, err := resolveLines(in.Lines, idx, claims, method)
		if err != nil {
			invalid = err
			return orders.Order{}, err
		}
		if len(res.priceDiffs) > 0 {
			conflict = map[string]any{"error": "price_changed", "lines": res.priceDiffs}
			return orders.Order{}, errors.New("price_changed")
		}
		if len(res.shortages) > 0 {
			conflict = map[string]any{"error": "out_of_stock", "lines": res.shortages}
			return orders.Order{}, errors.New("out_of_stock")
		}
		items := itemsTotal(res.lines)
		o := orders.Order{
			Lines:          res.lines,
			Buyer:          in.Buyer,
			Address:        in.Address,
			Shipping:       ship,
			Totals:         orders.Totals{ItemsBRL: items, ShippingBRL: ship.PriceBRL, TotalBRL: round2(items + ship.PriceBRL)},
			CollectaUserID: in.CollectaUserID,
			MarketingOptIn: in.MarketingOptIn,
			MarketingText:  marketingText(in.MarketingOptIn, in.MarketingText),
			Ads:            in.Ads.Clean(),
			Origin:         in.Origin.Clean(time.Now()),
			PaymentMethod:  method,
		}
		if ship.ServiceID == shipping.VaultServiceID {
			// Fica no cofre quando for pago (settle). O valor no Pix vale para o frete
			// grátis do envio, somado aos outros pedidos guardados.
			o.Vault = &orders.Vault{PixBRL: res.pixBRL, Place: placeOf(existing, in.CollectaUserID)}
		}
		if in.PromoCode == "" {
			return o, nil
		}
		itemCents := itemsCents(res.lines)
		if ref, refused := promoRejection(promoRule, existing, in.CollectaUserID, in.Buyer.CPF, itemCents, time.Now()); refused {
			conflict = ref.body()
			return orders.Order{}, errors.New("coupon_invalid")
		}
		discountBase := itemCents
		if promoRule.NovidadesHoras > 0 {
			discountBase = eligibleCents(res.lines, promoSKUs)
		}
		discount := promos.DiscountCents(discountBase, promoRule)
		o.Promo = &orders.Promo{Code: in.PromoCode, PercentBps: promoRule.PercentBps, ValueBRL: brl(discount), SKUs: promoSKUs}
		o.Totals.DiscountBRL = brl(discount)
		o.Totals.TotalBRL = brl(itemCents + cents(ship.PriceBRL) - discount)
		return o, nil
	})
	if err != nil {
		if conflict != nil {
			writeError(w, http.StatusConflict, conflict)
			return
		}
		if invalid != nil {
			writeError(w, http.StatusBadRequest, map[string]any{"error": invalid.Error()})
			return
		}
		// Falha ao ler ou gravar os pedidos ou o estoque: o erro vai para o log, não
		// para o comprador (G480).
		s.internalOrderError(w, "gravar pedido", err)
		return
	}
	// O cupom que a tentativa anterior segura e a nova pede tem de sair dela antes da
	// reserva: aí a troca vale já, como antes do G898.
	if holdsCoupon(previous, couponIDs) {
		if err := s.replaceAttempts(r.Context(), order, previous, replaces); err != nil {
			s.replaceFailed(r.Context(), w, order, err)
			return
		}
		previous = nil
	}
	if len(couponIDs) > 0 {
		var status int
		var body map[string]any
		order, status, body = s.reserveCoupons(r.Context(), order, couponIDs)
		if status != 0 {
			writeError(w, status, body)
			return
		}
	}

	apiURL := strings.TrimRight(s.Checkout.APIURL, "/")
	items := preferenceItems(order, apiURL)
	payer := s.preferencePayer(order)
	deviceID := cleanDeviceID(in.DeviceID)
	notificationURL := apiURL + "/api/orders/mp-webhook"
	prefStart := time.Now()
	pref, err := s.Checkout.Gateway.CreatePreference(r.Context(), mercadopago.PreferenceInput{
		OrderID:         order.ID,
		Number:          order.Number,
		Items:           items,
		Payer:           payer,
		Address:         preferenceAddress(order.Address),
		DeviceID:        deviceID,
		ReturnURL:       site + "/pedido/" + order.ID,
		NotificationURL: notificationURL,
		ExpiresAt:       order.ExpiresAt,
		Method:          mercadopago.Method(order.PaymentMethod),
		Installments:    installments(order),
	})
	steps.page = time.Since(prefStart)
	if err != nil {
		// G811: o erro já sai limpo de mercadopago.preferenceError (HTTP e código, ou o
		// tipo da falha de rede), sem resposta nem dado do comprador.
		s.logCheckout("pedido #%d cancelado, %v", order.Number, err)
		s.abandonOrder(r.Context(), order, err.Error())
		writeError(w, http.StatusBadGateway, map[string]any{"error": "pagamento indisponível no momento"})
		return
	}
	saved, err := attachPreference(s.Checkout.Orders, order.ID, pref)
	if err != nil {
		// O comprador não recebe o link do Mercado Pago: o pedido não pode ficar
		// pendente segurando estoque e cupom até vencer.
		s.abandonOrder(r.Context(), order, "falha ao gravar a preferência MP")
		s.internalOrderError(w, fmt.Sprintf("gravar preferência pedido #%d", order.Number), err)
		return
	}
	// O pedido novo já tem a página do Mercado Pago: só agora as tentativas anteriores são
	// trocadas (G898), antes do Pix do site e da resposta. Se a troca não vale (anterior paga
	// no meio, ou a gravação falhou duas vezes), o pedido novo é cancelado e não chega ao
	// comprador: nada de dois Pix valendo nem de estoque contado duas vezes.
	if err := s.replaceAttempts(r.Context(), saved, previous, replaces); err != nil {
		s.replaceFailed(r.Context(), w, saved, err)
		return
	}
	_, pixOn := s.pixGateway()
	steps.pixTried = pixOn && saved.PaymentMethod == orders.PaymentPix
	pixStart := time.Now()
	order = s.createSitePix(r.Context(), saved, items, payer, deviceID, notificationURL)
	steps.pix = time.Since(pixStart)
	s.logCheckout("pedido #%d criado: %s", order.Number, steps)
	s.recordOptInLater(order)
	writeJSON(w, withOpenOrder(s.orderCreated(order, site), openOrder))
}

// replacedNote é a nota da tentativa trocada por um pedido novo do mesmo comprador.
const replacedNote = "substituído por uma nova tentativa do mesmo comprador"

// errPreviousActive: uma tentativa anterior ficou valendo (paga no meio do caminho, por
// exemplo) e ainda segura ou já usou o estoque que o pedido novo contou como livre.
type errPreviousActive struct{ number int }

func (e errPreviousActive) Error() string {
	return fmt.Sprintf("o pedido #%d, anterior, ficou valendo", e.number)
}

// replaceOrders é o Store.Replace. É variável só para o teste simular a falha na gravação.
var replaceOrders = func(st *orders.Store, ids []string, match func(orders.Order) bool, note string, by int) ([]orders.Order, []orders.Order, error) {
	return st.Replace(ids, match, note, by)
}

// replaceAttempts troca as tentativas anteriores pelo pedido novo e só então solta os
// cupons delas e cancela o Pix: pago depois, tiraria o estoque de outro (G477). A gravação
// que falha é tentada de novo uma vez. Se alguma anterior ficou valendo, devolve
// errPreviousActive: o estoque que o pedido novo contou como livre não está livre.
func (s *Server) replaceAttempts(ctx context.Context, order orders.Order, previous []orders.Order, match func(orders.Order) bool) error {
	if len(previous) == 0 {
		return nil
	}
	ids := make([]string, 0, len(previous))
	for _, o := range previous {
		ids = append(ids, o.ID)
	}
	replaced, kept, err := replaceOrders(s.Checkout.Orders, ids, match, replacedNote, order.Number)
	if err != nil {
		s.logCheckout("pedido #%d: trocar as tentativas anteriores, tentando de novo: %v", order.Number, err)
		replaced, kept, err = replaceOrders(s.Checkout.Orders, ids, match, replacedNote, order.Number)
	}
	if err != nil {
		return err
	}
	for _, o := range replaced {
		s.releaseLater(ctx, o)
	}
	s.cancelPixLater(ctx, replaced...)
	if len(kept) > 0 {
		return errPreviousActive{number: kept[0].Number}
	}
	return nil
}

// replaceFailed cancela o pedido novo cuja troca não valeu, antes do Pix do site e da
// resposta. Anterior que ficou valendo: 409 previous_order_active, com o número dela.
// Gravação que falhou duas vezes: 500 erro_interno, e a anterior segue com o Pix dela.
func (s *Server) replaceFailed(ctx context.Context, w http.ResponseWriter, order orders.Order, err error) {
	var active errPreviousActive
	if errors.As(err, &active) {
		s.logCheckout("pedido #%d cancelado: %v", order.Number, err)
		s.abandonOrder(ctx, order, active.Error())
		writeError(w, http.StatusConflict, map[string]any{"error": "previous_order_active", "previousOrder": active.number})
		return
	}
	s.abandonOrder(ctx, order, "falha ao trocar as tentativas anteriores")
	s.internalOrderError(w, fmt.Sprintf("trocar tentativas pedido #%d", order.Number), err)
}

// holdsCoupon diz se alguma tentativa anterior ainda segura um dos cupons pedidos.
func holdsCoupon(previous []orders.Order, couponIDs []string) bool {
	for _, o := range previous {
		if !o.CouponsReleasedAt.IsZero() {
			continue
		}
		for _, c := range o.Coupons {
			if slices.Contains(couponIDs, c.ID) {
				return true
			}
		}
	}
	return false
}

// orderSteps é quanto cada passo da criação do pedido levou (G809, só log): a
// cotação do frete, a página do Mercado Pago e o Pix do site. Sem dado do comprador.
type orderSteps struct {
	shipping, page, pix time.Duration
	pixTried            bool
}

func (st orderSteps) String() string {
	pix := "-"
	if st.pixTried {
		pix = fmt.Sprintf("%d ms", st.pix.Milliseconds())
	}
	return fmt.Sprintf("frete %d ms, página do MP %d ms, Pix %s", st.shipping.Milliseconds(), st.page.Milliseconds(), pix)
}

// Códigos de erro do POST /api/orders que o site traduz (lote 122). O texto do erro
// vai só ao log, nunca à resposta.
const (
	errCheckoutUnavailable = "checkout_indisponivel"
	errInternal            = "erro_interno"
)

func (s *Server) internalOrderError(w http.ResponseWriter, step string, err error) {
	s.logCheckout("criar pedido, %s: %v", step, err)
	writeError(w, http.StatusInternalServerError, map[string]any{"error": errInternal})
}

// attachPreference grava no pedido a preferência criada. É variável só para o teste
// simular a falha na gravação.
var attachPreference = func(st *orders.Store, id string, pref mercadopago.Preference) (orders.Order, error) {
	return st.Update(id, func(o *orders.Order) {
		o.MP.PreferenceID = pref.ID
		o.MP.InitPoint = pref.InitPoint
	})
}

// abandonOrder cancela um pedido que acabou de ser criado e não chegou ao comprador,
// e solta os cupons. O estoque volta porque pedido cancelado não reserva. Só mexe no
// pedido que ainda está pendente.
func (s *Server) abandonOrder(ctx context.Context, order orders.Order, note string) {
	cancelled, err := s.Checkout.Orders.Update(order.ID, func(o *orders.Order) {
		if o.Status != orders.StatusPending {
			return
		}
		o.Status = orders.StatusCancelled
		o.Notes = appendNote(o.Notes, note)
	})
	if err != nil {
		s.logCheckout("cancelar pedido #%d (%s): %v", order.Number, note, err)
		return
	}
	s.releaseLater(ctx, cancelled)
}

// withOpenOrder põe no retorno da criação o pedido anterior do mesmo comprador com cartão
// ainda sem resposta. O checkout avisa dele em qualquer aparelho (lote 117). Ausente
// quando não há.
func withOpenOrder(out map[string]any, openOrder int) map[string]any {
	if openOrder != 0 {
		out["openOrder"] = openOrder
	}
	return out
}

// openCardOrder é o número do pedido mais recente do mesmo comprador com envio de cartão
// do site em aberto e ainda não pago, ou 0.
func openCardOrder(existing []orders.Order, buyer orders.Buyer, now time.Time) int {
	n, at := 0, time.Time{}
	for _, o := range existing {
		if o.MP.SiteCardOpen == nil || !isSameBuyer(o.Buyer, buyer) {
			continue
		}
		switch orders.EffectiveStatus(o, now) {
		case orders.StatusPending, orders.StatusFailed, orders.StatusExpired:
		default:
			continue
		}
		if o.CreatedAt.After(at) {
			n, at = o.Number, o.CreatedAt
		}
	}
	return n
}

func preferenceItems(o orders.Order, apiURL string) []mercadopago.Item {
	items := discountedItems(o.Lines, cents(o.Totals.DiscountBRL))
	bySKU := make(map[string]orders.Line, len(o.Lines))
	for _, l := range o.Lines {
		bySKU[l.SKU] = l
	}
	for i := range items {
		l := bySKU[items[i].ID]
		items[i].Description = lineDescription(l)
		items[i].PictureURL = absoluteImage(l.ImageURL, apiURL)
		items[i].Category = mercadopago.CategoryCollectibles
	}
	if o.Shipping.PriceBRL > 0 {
		items = append(items, mercadopago.Item{
			ID:      "frete",
			Title:   "Frete — " + strings.TrimSpace(o.Shipping.Company+" "+o.Shipping.ServiceName),
			Qty:     1,
			UnitBRL: o.Shipping.PriceBRL,
		})
	}
	return items
}

func lineDescription(l orders.Line) string {
	parts := make([]string, 0, 3)
	for _, p := range []string{l.Kind, l.Game, l.Meta} {
		if p != "" {
			parts = append(parts, p)
		}
	}
	return strings.Join(parts, " · ")
}

func absoluteImage(raw, apiURL string) string {
	if !strings.HasPrefix(raw, "/") {
		return raw
	}
	if apiURL == "" {
		return ""
	}
	return apiURL + raw
}

func preferenceAddress(a orders.Address) mercadopago.Address {
	return mercadopago.Address{
		ZipCode:    a.CEP,
		Street:     a.Street,
		Number:     a.Number,
		Complement: a.Complement,
		City:       a.City,
		State:      a.State,
	}
}

func (s *Server) preferencePayer(o orders.Order) mercadopago.Payer {
	payer := mercadopago.Payer{Name: o.Buyer.Name, Email: o.Buyer.Email, Phone: o.Buyer.Phone, CPF: o.Buyer.CPF}
	all, err := s.Checkout.Orders.List()
	if err != nil {
		s.logCheckout("histórico do comprador pedido #%d: %v", o.Number, err)
		return payer
	}
	payer.LastPurchase = lastPurchase(all, o.Buyer, time.Now())
	payer.FirstPurchase = payer.LastPurchase.IsZero()
	return payer
}

func lastPurchase(all []orders.Order, buyer orders.Buyer, now time.Time) time.Time {
	var last time.Time
	for _, o := range all {
		if o.Buyer.CPF != buyer.CPF && o.Buyer.Email != buyer.Email {
			continue
		}
		switch orders.EffectiveStatus(o, now) {
		case orders.StatusPaid, orders.StatusShipped, orders.StatusDelivered, orders.StatusVault:
			if o.PaidAt.After(last) {
				last = o.PaidAt
			}
		}
	}
	return last
}

func cleanDeviceID(raw string) string {
	id := strings.TrimSpace(raw)
	if len(id) > maxDeviceIDLen {
		return ""
	}
	return id
}

func anyCardPriced(lines []orders.Line) bool {
	for _, l := range lines {
		if l.CardPriced {
			return true
		}
	}
	return false
}

func installments(o orders.Order) int {
	switch o.PaymentMethod {
	case orders.PaymentPix:
		return 1
	}
	return maxInstallments
}

func validateBuyer(b *orders.Buyer) string {
	b.Name = strings.Join(strings.Fields(b.Name), " ")
	b.Email = strings.TrimSpace(strings.ToLower(b.Email))
	b.Phone = digits(b.Phone)
	b.CPF = digits(b.CPF)
	if len(b.Name) < 3 {
		return "nome inválido"
	}
	if !emailRe.MatchString(b.Email) {
		return "e-mail inválido"
	}
	if len(b.Phone) < 10 || len(b.Phone) > 11 {
		return "telefone inválido"
	}
	if !validCPF(b.CPF) {
		return "cpf inválido"
	}
	return ""
}

func validateAddress(a *orders.Address) string {
	a.CEP = digits(a.CEP)
	a.Street = strings.TrimSpace(a.Street)
	a.Number = strings.TrimSpace(a.Number)
	a.Complement = strings.TrimSpace(a.Complement)
	a.District = strings.TrimSpace(a.District)
	a.City = strings.TrimSpace(a.City)
	a.State = strings.ToUpper(strings.TrimSpace(a.State))
	recipient, ok := orders.CleanRecipient(a.Recipient)
	if !ok {
		return fmt.Sprintf("nome de quem recebe muito longo (até %d letras)", orders.MaxRecipientLen)
	}
	a.Recipient = recipient
	if len(a.CEP) != 8 {
		return "cep inválido"
	}
	if a.Street == "" || a.Number == "" || a.City == "" {
		return "endereço incompleto"
	}
	if len(a.State) != 2 {
		return "uf inválida"
	}
	return ""
}

func digits(s string) string {
	return nonDigit.ReplaceAllString(s, "")
}

func validCPF(cpf string) bool {
	if len(cpf) != 11 {
		return false
	}
	same := true
	for i := 1; i < 11; i++ {
		if cpf[i] != cpf[0] {
			same = false
			break
		}
	}
	if same {
		return false
	}
	check := func(n int) int {
		sum := 0
		for i := 0; i < n; i++ {
			sum += int(cpf[i]-'0') * (n + 1 - i)
		}
		d := (sum * 10) % 11
		if d == 10 {
			d = 0
		}
		return d
	}
	return check(9) == int(cpf[9]-'0') && check(10) == int(cpf[10]-'0')
}

func appendNote(notes, add string) string {
	if notes == "" {
		return add
	}
	return notes + "; " + add
}

type publicLine struct {
	Name      string  `json:"name"`
	Meta      string  `json:"meta,omitempty"`
	Kind      string  `json:"kind"`
	Qty       int     `json:"qty"`
	UnitBRL   float64 `json:"unitBRL"`
	ImageURL  string  `json:"imageURL,omitempty"`
	ShipsFrom string  `json:"shipsFrom,omitempty"`
	// SKU só vai no pedido que dá para comprar de novo (canBuyAgain). Sem ele, a página
	// não oferece a compra.
	SKU string `json:"sku,omitempty"`
	// Slug é o do produto na hora do pedido (G1434), para a compra do GA usar o mesmo
	// item_id do view_item. Pedido de antes vem sem.
	Slug string `json:"slug,omitempty"`
}

type publicCoupon struct {
	Code     string  `json:"code"`
	ValueBRL float64 `json:"valueBRL"`
	// Promo marca o código promocional (o.Promo). O site só manda ao GA o cupom com
	// essa marca; o de indicação é de uma pessoa e não vai (G1445).
	Promo bool `json:"promo,omitempty"`
}

type publicOrder struct {
	ID           string          `json:"id"`
	Number       int             `json:"number"`
	Status       orders.Status   `json:"status"`
	Lines        []publicLine    `json:"lines"`
	Totals       orders.Totals   `json:"totals"`
	Shipping     orders.Shipping `json:"shipping"`
	Coupons      []publicCoupon  `json:"coupons,omitempty"`
	TrackingCode string          `json:"trackingCode,omitempty"`
	InitPoint    string          `json:"initPoint,omitempty"`
	// CardOpen: um envio do cartão ainda pode cobrar. A página não oferece pagar nem
	// refazer o pedido.
	CardOpen bool `json:"cardOpen"`
	// CardReview: o Mercado Pago respondeu que está analisando esse envio.
	CardReview bool `json:"cardReview,omitempty"`
	// PaymentReceived: o dinheiro já entrou, no cartão ou no Pix, e o pedido ainda não
	// passou a pago (lote 231). Some quando ele passa.
	PaymentReceived bool `json:"paymentReceived,omitempty"`
	// Held: recusado, e os itens continuam reservados até ExpiresAt.
	Held bool `json:"held,omitempty"`
	// SiteRefusal: a última recusa foi do cartão no site, que soltou a reserva (lote 110).
	// A nova tentativa tem de passar pelo cartão do site, que confere o estoque antes de
	// cobrar; a página do Mercado Pago não confere (lote 121).
	SiteRefusal bool `json:"siteRefusal,omitempty"`
	// CardForm abre o cartão do site de novo na página do pedido, só com SiteRefusal e
	// enquanto ele ainda aceita tentativa. Vai só na página do pedido.
	CardForm *cardForm `json:"cardForm,omitempty"`
	// ReplacedBy: cancelado porque o pedido anterior do mesmo comprador foi pago.
	ReplacedBy int `json:"replacedBy,omitempty"`
	// SupersededBy: cancelado porque o mesmo comprador fez o pedido #N depois (G497). Só o
	// número: nada do pedido novo vai nesta página. Ausente: não foi trocado.
	SupersededBy int       `json:"supersededBy,omitempty"`
	ExpiresAt    time.Time `json:"expiresAt"`
	FirstName    string    `json:"firstName"`
	// RecipientFirstName é o primeiro nome de quem recebe, quando é outra pessoa.
	// Só o primeiro, como o de quem comprou: a página abre só com o link.
	RecipientFirstName string    `json:"recipientFirstName,omitempty"`
	CreatedAt          time.Time `json:"createdAt"`

	PaymentMethod orders.PaymentMethod `json:"paymentMethod,omitempty"`

	Pix *publicPix `json:"pix,omitempty"`

	// ReviewPath é o link para avaliar o pedido ("/avaliar/<token>", lote 257). Só vai
	// na página do pedido, quando ele foi entregue ou saiu há 7 dias ou mais, e ainda
	// não foi avaliado.
	ReviewPath string `json:"reviewPath,omitempty"`
	// Reviewed: o cliente já avaliou este pedido.
	Reviewed bool `json:"reviewed,omitempty"`
	// VaultUntil: pedido guardado no cofre, com a data limite (lote 258). VaultShipOrder:
	// já saiu do cofre, no envio do pedido #N. VaultShip: este pedido é só o frete do
	// "Enviar meu cofre", com os números que ele leva.
	VaultUntil     time.Time `json:"vaultUntil,omitzero"`
	VaultShipOrder int       `json:"vaultShipOrder,omitempty"`
	VaultShip      []int     `json:"vaultShip,omitempty"`
}

func publicView(o orders.Order, now time.Time, art map[string]string) publicOrder {
	status := orders.EffectiveStatus(o, now)
	out := publicOrder{
		ID:           o.ID,
		Number:       o.Number,
		Status:       status,
		Lines:        make([]publicLine, 0, len(o.Lines)),
		Totals:       o.Totals,
		Shipping:     o.Shipping,
		CardOpen:     o.MP.SiteCardOpen != nil && unpaid(status),
		TrackingCode: o.TrackingCode,
		ExpiresAt:    o.ExpiresAt,
		CreatedAt:    o.CreatedAt,

		PaymentMethod: o.PaymentMethod,
	}
	out.CardReview = out.CardOpen && o.MP.Status == "in_process"
	if o.StockPending != nil {
		// Pago, esperando a baixa no estoque: a página diz "não pague de novo" e segue
		// atualizando, no cartão e no Pix (G679).
		out.CardOpen, out.CardReview, out.PaymentReceived = true, true, true
	}
	out.Held = status == orders.StatusFailed && o.Reserves(now)
	out.SiteRefusal = status == orders.StatusFailed && o.MP.SiteCardTries > 0 && !o.MP.HeldAfterRefusal
	if status == orders.StatusCancelled {
		out.ReplacedBy = o.ReplacedBy
		out.SupersededBy = o.SupersededBy
	}
	if parts := strings.Fields(o.Buyer.Name); len(parts) > 0 {
		out.FirstName = parts[0]
	}
	if parts := strings.Fields(o.Address.Recipient); len(parts) > 0 {
		out.RecipientFirstName = parts[0]
	}
	for _, c := range o.Coupons {
		out.Coupons = append(out.Coupons, publicCoupon{Code: c.Code, ValueBRL: c.ValueBRL})
	}
	if o.Promo != nil {
		out.Coupons = append(out.Coupons, publicCoupon{Code: o.Promo.Code, ValueBRL: o.Promo.ValueBRL, Promo: true})
	}
	again := canBuyAgain(o, now)
	for _, l := range o.Lines {
		out.Lines = append(out.Lines, publicLine{
			Name:      l.Name,
			Meta:      publicMeta(l),
			Kind:      l.Kind,
			Qty:       l.Qty,
			UnitBRL:   l.UnitBRL,
			ImageURL:  storefrontImage(orderLineImage(l, art)),
			ShipsFrom: l.ShipsFrom,
			Slug:      l.Slug,
		})
		if again {
			out.Lines[len(out.Lines)-1].SKU = l.SKU
		}
	}
	if (status == orders.StatusPending || status == orders.StatusFailed) && o.MP.Pix == nil && o.StockPending == nil {
		out.InitPoint = o.MP.InitPoint
	}
	if o.Vault != nil {
		if o.Kept() {
			out.VaultUntil = o.Vault.Until
		}
		out.VaultShipOrder = o.Vault.ShipOrder
	}
	if o.VaultShip != nil {
		out.VaultShip = slices.Clone(o.VaultShip.Orders)
	}
	return out
}

// canBuyAgain diz se a página do pedido pode oferecer os mesmos itens de novo (lote 242):
// vencido, ou recusado com a reserva já solta. Nunca quando já houve pagamento aprovado (de
// valor diferente, por exemplo) ou um cartão ainda pode cobrar, para ninguém pagar duas
// vezes, nem quando o item foi vendido no balcão.
func canBuyAgain(o orders.Order, now time.Time) bool {
	switch orders.EffectiveStatus(o, now) {
	case orders.StatusExpired, orders.StatusFailed:
	default:
		return false
	}
	return !o.Reserves(now) && !o.MP.HasApproved() && !cardMayCharge(o.MP) && o.CounterSoldAt.IsZero()
}

// reservedClaims é o estoque que os pedidos abertos seguram agora, sem os que mine escolhe,
// com as reservas dos kits (packClaims). É a mesma conta do pedido (G1431).
func (s *Server) reservedClaims(mine func(orders.Order) bool) (map[string]int, error) {
	reserved, err := s.Checkout.Orders.ReservedExcept(time.Now(), mine)
	if err != nil {
		return nil, err
	}
	return s.packClaims(reserved)
}

// cardMayCharge: envio do cartão no site em aberto, ou pagamento em análise no Mercado Pago,
// também o da página dele, que não deixa SiteCardOpen. O Pix sem pagar fica "pending" e não conta.
func cardMayCharge(mp orders.MP) bool {
	return mp.MayCharge()
}

var internalCode = regexp.MustCompile(`^\d{5,}$`)

// publicMeta drops the internal code that an old order may have saved as the description
// of a sealed product or accessory. Short digits stay: there is a set named 151.
func publicMeta(l orders.Line) string {
	if l.Kind != "" && l.Kind != trades.KindSingle && internalCode.MatchString(l.Meta) {
		return ""
	}
	return l.Meta
}

func withPhotoBase(o publicOrder, base string) publicOrder {
	for i := range o.Lines {
		if strings.HasPrefix(o.Lines[i].ImageURL, itemPhotosPath) {
			o.Lines[i].ImageURL = base + o.Lines[i].ImageURL
		}
	}
	return o
}

func (s *Server) handleOrderGet(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var asked int64
	if pid := r.URL.Query().Get("payment_id"); pid != "" && s.Checkout.Gateway != nil {
		if n, err := strconv.ParseInt(pid, 10, 64); err == nil {
			asked = n
			pay, err := s.Checkout.Gateway.GetPayment(r.Context(), n)
			switch {
			case err != nil:
				// P0 #164: a falha da leitura sumia, e o JA PAGUEI ficava sem resposta sem
				// rastro. O erro só traz o número e o tipo da falha. O 404 fica de fora: o
				// endereço é público, e número inventado não enche o log.
				if !strings.HasSuffix(err.Error(), "HTTP 404") {
					s.logCheckout("consulta com payment_id: %v", err)
				}
			case pay.ID != n:
				// G1327: a resposta de outro número não é deste toque no JÁ PAGUEI. Não dá
				// baixa; a checagem dos vencidos e o aviso do Mercado Pago leem de novo.
				s.logCheckout("consulta com payment_id %d: resposta de outro pagamento", n)
			case pay.ExternalReference == id:
				if err := s.applyPayment(r.Context(), pay); err != nil {
					s.logCheckout("sync payment %d: %v", n, err)
				}
			}
		}
	}
	o, err := s.Checkout.Orders.Get(id)
	if errors.Is(err, orders.ErrNotFound) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	o, _ = s.checkSitePix(r.Context(), o, asked)
	now := time.Now()
	view := publicView(o, now, s.listingArt())
	view.CardForm = s.siteCardRetry(o, view)
	out := withPhotoBase(view, publicBase(r))
	out.Pix = pixView(o, now)
	out.ReviewPath, out.Reviewed = s.avalPath(o, now)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, out)
}

// siteCardRetry é o formulário do cartão para tentar de novo depois de uma recusa no site.
// Sem ele (chave do cartão desligada, tentativas esgotadas, cupom liberado), a página manda
// ao carrinho, e não à página do Mercado Pago, que cobraria sem conferir o estoque.
func (s *Server) siteCardRetry(o orders.Order, view publicOrder) *cardForm {
	if !view.SiteRefusal || o.MP.SiteCardTries >= maxSiteCardTries || !o.CouponsReleasedAt.IsZero() {
		return nil
	}
	return s.cardFormFor(o)
}

func (s *Server) logCheckout(format string, args ...any) {
	fmt.Printf("[CHECKOUT] "+format+"\n", args...)
}

type webhookBody struct {
	Type   string `json:"type"`
	Action string `json:"action"`
	Data   struct {
		ID string `json:"id"`
	} `json:"data"`
}

// mpWebhookMaxBody é o teto do corpo do aviso do Mercado Pago (G922). O aviso de
// pagamento da documentação tem 181 bytes; 64 KB é mais de 300 vezes isso.
const mpWebhookMaxBody = 64 << 10

// readWebhookBody lê o corpo do aviso até o teto. Corpo grande demais ou que não é
// JSON segue como antes (valem o tipo e o número da consulta) e deixa só 1 linha no
// log, com os tamanhos e nada do conteúdo.
func (s *Server) readWebhookBody(w http.ResponseWriter, r *http.Request, body *webhookBody) {
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, mpWebhookMaxBody))
	var tooBig *http.MaxBytesError
	if errors.As(err, &tooBig) {
		s.logCheckout("aviso do pagamento: corpo acima de %d KB, ignorado (lidos %d bytes, Content-Length %d)", mpWebhookMaxBody>>10, len(raw), r.ContentLength)
		return
	}
	if len(raw) == 0 && err == nil {
		return
	}
	// O mesmo decodificador de antes: campo com tipo errado não apaga os outros, e o
	// que vem depois do JSON fica de fora.
	if derr := json.NewDecoder(bytes.NewReader(raw)).Decode(body); derr != nil || err != nil {
		s.logCheckout("aviso do pagamento: corpo inválido (%d bytes, Content-Length %d)", len(raw), r.ContentLength)
	}
}

// feedNotice diz se o aviso veio no formato antigo do Mercado Pago (IPN, "Feed v2.0"):
// ?topic=payment&id=N, sem type nem data.id. O aviso assinado sempre traz type=payment
// e data.id; com qualquer um dos dois, o aviso passa pela assinatura.
func feedNotice(q url.Values) bool {
	return q.Get("topic") == "payment" && q.Get("id") != "" && !q.Has("type") && !q.Has("data.id")
}

func (s *Server) handleMPWebhook(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	var body webhookBody
	s.readWebhookBody(w, r, &body)
	topic := q.Get("type")
	if topic == "" {
		topic = q.Get("topic")
	}
	if topic == "" {
		topic = body.Type
	}
	dataID := q.Get("data.id")
	if dataID == "" {
		dataID = q.Get("id")
	}
	if dataID == "" {
		dataID = body.Data.ID
	}
	if topic != "payment" {
		writeJSON(w, map[string]bool{"ok": true})
		return
	}
	if s.Checkout.WebhookSecret == "" {
		s.logRefusedNotice(dataID, time.Now())
		http.Error(w, "webhook secret not configured", http.StatusUnauthorized)
		return
	}
	if err := mercadopago.ValidateSignature(r.Header.Get("x-signature"), r.Header.Get("x-request-id"), dataID, s.Checkout.WebhookSecret); err != nil {
		if feedNotice(q) {
			// G586: aviso no formato antigo (Feed, ?topic=payment&id=N) sem assinatura
			// válida. Continua sem gravar nada e sem ler o Mercado Pago; o mesmo pagamento
			// chega no aviso assinado, que grava. O 200 só faz o Mercado Pago parar de
			// repetir o antigo.
			s.logFeedNotice(dataID, time.Now())
			writeJSON(w, map[string]bool{"ok": true})
			return
		}
		s.logRefusedNotice(dataID, time.Now())
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	id, err := strconv.ParseInt(dataID, 10, 64)
	if err != nil {
		http.Error(w, "bad payment id", http.StatusBadRequest)
		return
	}
	if s.Checkout.Gateway == nil {
		http.Error(w, "checkout desligado", http.StatusServiceUnavailable)
		return
	}
	pay, err := s.Checkout.Gateway.GetPayment(r.Context(), id)
	if err != nil {
		// Só o número do pagamento e o HTTP (ou o tipo da falha de rede): o erro já
		// sai limpo de mercadopago.paymentError, sem resposta nem dado de quem pagou.
		s.logCheckout("aviso do pagamento: leitura no Mercado Pago falhou, %v", err)
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if err := s.applyPayment(r.Context(), pay); err != nil {
		// Sem 200: o Mercado Pago manda o aviso de novo, e o pagamento não se perde
		// quando o arquivo de pedidos não grava (disco cheio, volume fora).
		s.logCheckout("apply payment %d: %v", id, err)
		http.Error(w, "pagamento não gravado", http.StatusInternalServerError)
		return
	}
	s.logCheckout("webhook payment %d %s (%s) → order %s", pay.ID, pay.Status, pay.StatusDetail, s.orderTag(pay.ExternalReference))
	writeJSON(w, map[string]bool{"ok": true})
}

func (s *Server) applyPayment(ctx context.Context, pay mercadopago.Payment) error {
	if pay.ExternalReference == "" {
		return nil
	}
	var replaced []orders.Order
	var stockErr error
	// O alerta interno sai depois que o pedido gravou, e só quando a nota é nova: o aviso
	// repetido do Mercado Pago não manda de novo (G84, G1295, G1296).
	var duplicate, becameOversold bool
	o, err := s.Checkout.Orders.TransactAll(pay.ExternalReference, func(o *orders.Order, others []*orders.Order) error {
		now := time.Now()
		status := orders.EffectiveStatus(*o, now)
		wasOversold := status == orders.StatusOversold
		defer func() { becameOversold = !wasOversold && o.Status == orders.StatusOversold }()
		reserved := o.Reserves(now)
		mark := o.StockPending
		// Antes deste aviso o cartão já podia cobrar (envio do site em aberto ou pagamento em
		// análise, G1304): o comprador pode ter feito outro pedido enquanto esperava.
		hadOpenSend := cardMayCharge(o.MP) || mark != nil
		// Toda tentativa fica registrada, também a que não muda o pedido: recusa de
		// pedido cancelado (substituído por outro) ou já pago.
		o.MP.RecordAttempt(orders.PaymentAttempt{
			PaymentID: pay.ID, Status: pay.Status, StatusDetail: pay.StatusDetail, Method: pay.Method, Type: pay.Type,
			Installments: pay.Installments, AmountBRL: pay.AmountBRL, OrderStatus: status, CreatedAt: pay.CreatedAt,
		}, now)
		if refusedPayment(pay.Status) && fromSend(pay, o.MP.SiteCardOpen) {
			o.MP.SiteCardOpen = nil
		}
		if mark != nil {
			if pay.ID != mark.PaymentID || pay.Status != "approved" {
				duplicate = s.payWhileStockPending(o, pay, now)
				return nil
			}
			status, reserved = mark.Was, mark.Held
		}
		switch status {
		case orders.StatusPaid, orders.StatusShipped, orders.StatusDelivered, orders.StatusVault:
			if pay.ID != o.MP.PaymentID && pay.Status == "approved" {
				duplicate = noteOnce(o, duplicateNote(pay.ID))
			}
			if pay.ID == o.MP.PaymentID && (pay.Status == "refunded" || pay.Status == "charged_back") {
				from := o.Status
				o.Status = orders.StatusRefunded
				o.MP.Status = pay.Status
				s.refundStock(o, from, now)
			}
			return nil
		case orders.StatusOversold, orders.StatusRefunded:
			if o.MP.PaymentID == 0 {
				o.MP.PaymentID = pay.ID
				o.MP.Status = pay.Status
				o.MP.Method = pay.Method
			}
			// Outro pagamento aprovado no pedido em conferência ou já estornado: o dinheiro
			// entrou e o pedido não muda (G1295). A loja devolve ou combina com o cliente.
			if pay.ID != o.MP.PaymentID && pay.Status == "approved" {
				duplicate = noteOnce(o, duplicateNote(pay.ID))
			}
			// Estorno ou chargeback do pagamento do pedido oversold (G949): a baixa pode
			// ter vendido parte das linhas antes de falhar, e essas voltam ao estoque. Só o
			// pagamento do pedido; pedido já estornado e aviso repetido não mudam nada.
			if status == orders.StatusOversold && pay.ID == o.MP.PaymentID && (pay.Status == "refunded" || pay.Status == "charged_back") {
				from := o.Status
				o.Status = orders.StatusRefunded
				o.MP.Status = pay.Status
				s.refundStock(o, from, now)
			}
			return nil
		case orders.StatusCancelled:
			if pay.Status != "approved" {
				return nil
			}
		}
		// Recusa de outro pagamento (envio anterior, aviso repetido, página do Mercado Pago)
		// não solta a reserva enquanto o envio do site em aberto ainda pode cobrar.
		if refusedPayment(pay.Status) && notTheOpenSend(pay, o.MP.SiteCardOpen) {
			return nil
		}
		o.MP.PaymentID = pay.ID
		o.MP.Status = pay.Status
		o.MP.Method = pay.Method
		o.MP.StatusDetail = pay.StatusDetail
		o.MP.Installments = pay.Installments
		switch pay.Status {
		case "approved":
			notes, soldOut := o.Notes, false
			if !reserved {
				soldOut, stockErr = s.paidWithoutHold(o, pay, status, others, now)
			}
			if stockErr == nil && !soldOut {
				stockErr = s.settle(o, pay, now)
				if stockErr == nil {
					settleVaultShip(o, others, now)
				}
			}
			// O estoque não leu ou não gravou. O pagamento fica marcado no pedido, com as
			// unidades que já saíram, e quem chamou recebe o erro: o Mercado Pago manda o
			// aviso de novo, e a conferência automática também tenta (G679).
			if stockErr != nil {
				o.Notes = notes
				o.HoldPaid(pay.ID, status, reserved, now)
				return nil
			}
			o.StockPending = nil
			// Cobrado com o envio do site em aberto ou depois da análise: os pedidos que o
			// mesmo comprador fez depois, enquanto esperava, ficariam pagos em dobro (lote 117,
			// G1304).
			if hadOpenSend && (o.Status == orders.StatusPaid || o.Status == orders.StatusOversold) {
				replaced = replaceNewer(*o, others, now)
			}
			return nil
		case "rejected", "cancelled":
			if pixRanOut(o, pay, now) {
				return nil
			}
			o.Status = orders.StatusFailed
			// Sem a chave do site, a recusa é da página do Mercado Pago (lote 116). O Pix do
			// site recusado ou cancelado não segura: o pedido com Pix no site não mostra a
			// página do Mercado Pago, e o item ficaria preso até o prazo (lote 143).
			o.MP.HeldAfterRefusal = pay.SiteKey == "" && !isSitePix(o, pay)
		}
		return nil
	})
	if errors.Is(err, orders.ErrNotFound) {
		// A resposta segue 200 (o Mercado Pago pararia de repetir de qualquer jeito), mas a
		// linha é outra: um pagamento de verdade sem pedido não passa por aviso comum (G1298).
		s.logCheckout("aviso do pagamento %d %s: nenhum pedido com a referência %q", pay.ID, pay.Status, shortRef(pay.ExternalReference))
		return nil
	}
	if err != nil {
		return err
	}
	if duplicate {
		s.alertPayment("Pagamento duplicado", "Pedido #%d: o pagamento %d foi aprovado a mais, com o pedido %s. Devolva no Mercado Pago ou marque como resolvido no painel.", o.Number, pay.ID, alertStatusWord(o))
	}
	if becameOversold {
		s.alertPayment("Pedido pago sem estoque", "Pedido #%d: pago (pagamento %d), mas sem estoque livre. Ficou em conferência e o cliente espera contato pelo WhatsApp.", o.Number, pay.ID)
	}
	if stockErr != nil && o.StockPending != nil && o.StockPending.Tries == stockPendingAlertTries {
		s.alertPayment("Baixa no estoque travada", "Pedido #%d: pago (pagamento %d), e a baixa no estoque falhou %d vezes em %s. O cliente vê \"pagamento recebido\". Confira o estoque no painel.", o.Number, o.StockPending.PaymentID, o.StockPending.Tries, time.Since(o.StockPending.Since).Round(time.Minute))
	}
	if stockErr != nil {
		return fmt.Errorf("pedido #%d pago, baixa no estoque pendente (tentativa %d): %w", o.Number, o.StockPending.Tries, stockErr)
	}
	s.releaseLater(ctx, o)
	for _, r := range replaced {
		s.logCheckout("pedido #%d cancelado: o pedido #%d, anterior, do mesmo comprador foi pago", r.Number, o.Number)
		s.releaseLater(ctx, r)
	}
	// O Pix dos pedidos trocados é cancelado em segundo plano: o aviso do Mercado Pago não
	// espera mais o Mercado Pago responder (metade do G377).
	s.cancelPixLater(ctx, replaced...)
	return nil
}

// payWhileStockPending cuida do aviso que chega com o pedido pago esperando a baixa, quando
// não é o próprio pagamento aprovado de novo. Diz se anotou agora um pagamento duplicado.
func (s *Server) payWhileStockPending(o *orders.Order, pay mercadopago.Payment, now time.Time) bool {
	if pay.ID != o.StockPending.PaymentID {
		return pay.Status == "approved" && noteOnce(o, duplicateNote(pay.ID))
	}
	switch pay.Status {
	case "refunded", "charged_back":
		o.Status = orders.StatusRefunded
	case "rejected", "cancelled":
		o.Status = orders.StatusFailed
		o.MP.HeldAfterRefusal = false
	default: // em análise, por exemplo: segue esperando
		o.StockPending.LastTry = now
		return false
	}
	// O dinheiro não está mais com a loja: volta o que tinha saído.
	o.MP.Status, o.MP.StatusDetail = pay.Status, pay.StatusDetail
	o.StockPending = nil
	s.returnStock(o, now)
	return false
}

// replaceNewer cancela os pedidos pendentes do mesmo comprador criados depois de paid,
// soltando a reserva. Nunca mexe em pedido pago nem em pedido com outro envio em aberto.
// O recusado na página do Mercado Pago que ainda segura o item também é cancelado (lote 143):
// sem isso, a pessoa que já pagou é chamada a pagar de novo e a unidade fica presa.
func replaceNewer(paid orders.Order, others []*orders.Order, now time.Time) []orders.Order {
	var out []orders.Order
	for _, n := range others {
		if !isSameBuyer(paid.Buyer, n.Buyer) || !n.CreatedAt.After(paid.CreatedAt) {
			continue
		}
		st := orders.EffectiveStatus(*n, now)
		held := st == orders.StatusFailed && n.Reserves(now)
		if (st != orders.StatusPending && !held) || cardMayCharge(n.MP) {
			continue
		}
		n.Status = orders.StatusCancelled
		n.ReplacedBy = paid.Number
		n.Notes = appendNote(n.Notes, fmt.Sprintf("cancelado: o pedido #%d, anterior, do mesmo comprador foi pago", paid.Number))
		n.UpdatedAt = now
		out = append(out, *n)
	}
	return out
}

// isSameBuyer é a regra de "mesmo comprador" da criação do pedido: CPF ou e-mail.
func isSameBuyer(a, b orders.Buyer) bool {
	return (a.CPF != "" && a.CPF == b.CPF) || (a.Email != "" && a.Email == b.Email)
}

// lateReason diz, na nota, por que o pedido pago não segurava mais o estoque.
var lateReason = map[orders.Status]string{
	orders.StatusCancelled: "cancelado",
	orders.StatusExpired:   "vencido",
	orders.StatusFailed:    "recusado",
}

// paidWithoutHold cuida do pagamento aprovado de um pedido que não segurava mais o estoque:
// cancelado (G477), vencido ou recusado (G667). A unidade pode ser de outro pedido agora.
// Se o que falta só cabe no que outros compradores reservam, quem pagou atrasado fica
// oversold, com a nota, e o outro segue com a reserva. A reserva do próprio comprador (a
// nova tentativa dele) não conta. Devolve true quando já resolveu o pedido; senão o settle
// segue como sempre.
func (s *Server) paidWithoutHold(o *orders.Order, pay mercadopago.Payment, was orders.Status, others []*orders.Order, now time.Time) (bool, error) {
	note := fmt.Sprintf("pagamento %d aprovado com o pedido já %s", pay.ID, lateReason[was])
	if was == orders.StatusCancelled {
		o.Notes = appendNote(o.Notes, note)
	}
	if math.Abs(pay.AmountBRL-o.Totals.TotalBRL) >= 0.01 {
		return false, nil // o settle marca o valor diferente
	}
	held := make([]orders.Order, 0, len(others))
	for _, n := range others {
		if !isSameBuyer(o.Buyer, n.Buyer) {
			held = append(held, *n)
		}
	}
	if err := s.adoptRecordedSales(o); err != nil {
		return false, err
	}
	taken, err := s.takesReserved(*o, orders.ReservedBy(held, now))
	if err != nil || !taken {
		return false, err
	}
	if was != orders.StatusCancelled {
		o.Notes = appendNote(o.Notes, note)
	}
	o.Status = orders.StatusOversold
	o.Notes = appendNote(o.Notes, "sem estoque livre: a unidade está reservada para outro pedido")
	return true, nil
}

// settle dá baixa no estoque e marca o pedido pago. Erro é estoque que não leu ou não
// gravou: quem chama guarda o pagamento e tenta de novo. Falta de estoque não é erro.
func (s *Server) settle(o *orders.Order, pay mercadopago.Payment, now time.Time) error {
	if math.Abs(pay.AmountBRL-o.Totals.TotalBRL) >= 0.01 {
		o.Status = orders.StatusFailed
		o.Notes = appendNote(o.Notes, fmt.Sprintf("valor pago %.2f difere do total %.2f", pay.AmountBRL, o.Totals.TotalBRL))
		return nil
	}
	if err := s.adoptRecordedSales(o); err != nil {
		return err
	}
	plan, _, short, err := s.planStock(*o)
	if err != nil {
		return err
	}
	if short != "" {
		o.Status = orders.StatusOversold
		o.Notes = appendNote(o.Notes, short)
		return nil
	}
	if err := s.sellStock(o, plan, now); err != nil {
		return err
	}
	if !o.CouponsReleasedAt.IsZero() {
		o.Notes = appendNote(o.Notes, "cupons liberados antes do pagamento")
		s.logCheckout("pedido #%d pago com cupons já liberados: %s", o.Number, strings.Join(codesOf(o.Coupons), ", "))
	}
	o.Status = orders.StatusPaid
	o.PaidAt = now
	if o.Vault != nil && o.Shipping.ServiceID == shipping.VaultServiceID {
		o.Status = orders.StatusVault
		o.Vault.Until = s.cofreConfig().Until(now)
	}
	return nil
}

func bySKU(all []trades.Trade, game, sku string) []trades.Trade {
	out := make([]trades.Trade, 0, 2)
	for _, t := range all {
		if trades.SKU(game, t) == sku {
			out = append(out, t)
		}
	}
	return out
}

func (s *Server) handleOrdersList(w http.ResponseWriter, r *http.Request) {
	if uid := strings.TrimSpace(r.URL.Query().Get("collectaUserId")); uid != "" {
		s.handleUserOrders(w, r, uid)
		return
	}
	if !s.requireAdmin(w, r) {
		return
	}
	all, err := s.Checkout.Orders.List()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	now := time.Now()
	art := s.listingArt()
	for i := range all {
		all[i].Status = orders.EffectiveStatus(all[i], now)
		all[i].MP.Pix = nil
		for j := range all[i].Lines {
			all[i].Lines[j].ImageURL = orderLineImage(all[i].Lines[j], art)
		}
	}
	writeJSON(w, s.adminOrders(all))
}

// handleUserOrders lista os pedidos feitos com a conta uid.
func (s *Server) handleUserOrders(w http.ResponseWriter, r *http.Request, uid string) {
	if !s.requireStorefront(w, r) {
		return
	}
	all, err := s.Checkout.Orders.List()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	now := time.Now()
	art := s.listingArt()
	out := make([]publicOrder, 0)
	for _, o := range all {
		if o.CollectaUserID == uid {
			out = append(out, withPhotoBase(publicView(o, now, art), publicBase(r)))
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, out)
}

func (s *Server) handleOrderPatch(w http.ResponseWriter, r *http.Request) {
	if !s.requireAdmin(w, r) {
		return
	}
	var in struct {
		Status       *string `json:"status"`
		TrackingCode *string `json:"trackingCode"`
		Notes        *string `json:"notes"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	var bad, partial string
	var opened, cancelled bool
	o, err := s.Checkout.Orders.Transact(r.PathValue("id"), func(o *orders.Order) error {
		if in.TrackingCode != nil {
			o.TrackingCode = strings.TrimSpace(*in.TrackingCode)
		}
		if in.Notes != nil {
			o.Notes = strings.TrimSpace(*in.Notes)
		}
		if in.Status == nil {
			return nil
		}
		now := time.Now()
		current := orders.EffectiveStatus(*o, now)
		to := orders.Status(*in.Status)
		if err := orders.CanSetStatus(*o, to, now); err != nil {
			bad = fmt.Sprintf("não dá para mudar de %s para %s", current, *in.Status)
			return err
		}
		if needsStock(current, to) {
			plan, packs, short, err := s.planStock(*o)
			opened = packs
			if err != nil {
				if !opened {
					return err
				}
				short = err.Error()
			}
			if short != "" {
				bad = short + ": dê entrada no estoque antes de marcar o pedido como " + string(to)
				return errors.New(bad)
			}
			if err := s.sellStock(o, plan, now); err != nil {
				partial = err.Error()
				o.Notes = appendNote(o.Notes, partial)
				return nil
			}
			o.StockReturnedAt = time.Time{}
			o.DropClosedReturns()
		}
		if err := orders.SetStatus(o, to, now); err != nil {
			return err
		}
		if to == orders.StatusVault && o.Vault.Until.IsZero() {
			o.Vault.Until = s.cofreConfig().Until(o.PaidAt)
		}
		if releasesStock(to) {
			s.refundStock(o, current, now)
		}
		cancelled = to == orders.StatusCancelled && current != orders.StatusCancelled
		return nil
	})
	if errors.Is(err, orders.ErrNotFound) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if err != nil {
		if bad != "" {
			if opened {
				halfWritten(w)
			}
			http.Error(w, bad, http.StatusConflict)
			return
		}
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if in.Status != nil {
		s.releaseLater(r.Context(), o)
	}
	if cancelled {
		// Cancelado no painel, o Pix do pedido para de valer no Mercado Pago (G477).
		s.cancelPixLater(r.Context(), o)
	}
	if partial != "" {
		halfWritten(w)
		http.Error(w, partial, http.StatusConflict)
		return
	}
	writeJSON(w, s.adminOrder(o))
}
