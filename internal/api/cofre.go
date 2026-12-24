package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"opdeals/internal/cofre"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/shipping"
)

// Cofre "Guarda na Collecta" (lote 258). O cliente logado compra, paga sem frete e o
// pedido fica guardado na loja (status "vault") até ele pedir o envio de tudo junto em
// "Enviar meu cofre". Os números ficam em internal/cofre.Default; desligado, o
// checkout não muda.

// maxPlaceLen é o tamanho do campo "local" do painel.
const maxPlaceLen = 120

func (s *Server) cofreConfig() cofre.Config {
	if s.Cofre != nil {
		return *s.Cofre
	}
	return cofre.Default
}

// withVault põe "Guardar no meu cofre" na cotação do checkout, antes da retirada, quando
// o cofre está ligado, o cliente está logado e o carrinho cabe (cofre.Config.Offer).
func (s *Server) withVault(services []shipping.Service, uid string, lines []orders.Line, pixItems float64) []shipping.Service {
	if !s.cofreConfig().Offer(strings.TrimSpace(uid), lines, pixItems) {
		return services
	}
	at := len(services)
	for i, sv := range services {
		if sv.ID == shipping.PickupServiceID {
			at = i
			break
		}
	}
	return slices.Insert(services, at, shipping.Vault())
}

// keptOf são os pedidos ainda guardados da conta uid, do mais antigo ao mais novo.
func keptOf(all []orders.Order, uid string) []orders.Order {
	out := make([]orders.Order, 0)
	if uid == "" {
		return out
	}
	for _, o := range all {
		if o.CollectaUserID == uid && o.Status == orders.StatusVault && o.Kept() {
			out = append(out, o)
		}
	}
	slices.SortFunc(out, func(a, b orders.Order) int { return a.Number - b.Number })
	return out
}

// placeOf é o "local" que o painel já deu ao cofre da conta uid. O pedido novo que entra
// no cofre vai para o mesmo lugar; sem local, fica vazio (não há valor padrão).
func placeOf(all []orders.Order, uid string) string {
	for _, o := range keptOf(all, uid) {
		if o.Vault.Place != "" {
			return o.Vault.Place
		}
	}
	return ""
}

func vaultLines(kept []orders.Order) []orders.Line {
	lines := make([]orders.Line, 0)
	for _, o := range kept {
		lines = append(lines, o.Lines...)
	}
	return lines
}

func vaultPix(kept []orders.Order) float64 {
	sum := 0.0
	for _, o := range kept {
		sum += o.Vault.PixBRL
	}
	return round2(sum)
}

// quoteVault cota o envio do cofre inteiro: o pacote real dos itens (envelope ou caixa,
// shipping.Pack, a mesma embalagem do checkout) e o frete grátis pela mesma regra do
// checkout sobre a soma no Pix. Retirada na loja também vale; juntar e cofre, não.
func (s *Server) quoteVault(ctx context.Context, cep string, kept []orders.Order) ([]shipping.Service, bool) {
	services, failed := s.quoteShipping(ctx, cep, vaultLines(kept), vaultPix(kept))
	return slices.DeleteFunc(services, func(sv shipping.Service) bool { return sv.ID == shipping.JoinServiceID }), failed
}

// vaultView é um pedido guardado, para /conta/cofre e o painel.
type vaultView struct {
	ID        string       `json:"id"`
	Number    int          `json:"number"`
	Lines     []publicLine `json:"lines"`
	PixBRL    float64      `json:"pixBRL"`
	PaidAt    time.Time    `json:"paidAt"`
	Until     time.Time    `json:"until,omitzero"`
	DaysKept  int          `json:"daysKept"`
	Warning   int          `json:"warning,omitempty"`
	Overdue   bool         `json:"overdue,omitempty"`
	ItemCount int          `json:"itemCount"`
}

func (s *Server) vaultViewOf(o orders.Order, now time.Time, art map[string]string) vaultView {
	cfg := s.cofreConfig()
	v := vaultView{
		ID: o.ID, Number: o.Number, PixBRL: o.Vault.PixBRL, PaidAt: o.PaidAt, Until: o.Vault.Until,
		DaysKept: cofre.DaysKept(o.PaidAt, now), Warning: cfg.Warning(o.PaidAt, now), Overdue: cofre.Overdue(o.Vault.Until, now),
		Lines: make([]publicLine, 0, len(o.Lines)),
	}
	for _, l := range o.Lines {
		v.Lines = append(v.Lines, publicLine{
			Name: l.Name, Meta: publicMeta(l), Kind: l.Kind, Qty: l.Qty, UnitBRL: l.UnitBRL,
			ImageURL: storefrontImage(orderLineImage(l, art)), ShipsFrom: l.ShipsFrom,
		})
		v.ItemCount += l.Qty
	}
	return v
}

// pendingVaultShip é o pedido de frete do cofre ainda sem pagar da conta uid, se houver.
func pendingVaultShip(all []orders.Order, uid string, now time.Time) (orders.Order, bool) {
	for _, o := range all {
		if o.VaultShip != nil && o.CollectaUserID == uid && orders.EffectiveStatus(o, now) == orders.StatusPending {
			return o, true
		}
	}
	return orders.Order{}, false
}

// handleVaultGet é o /conta/cofre: GET /api/storefront/cofre?collectaUserId=.
func (s *Server) handleVaultGet(w http.ResponseWriter, r *http.Request) {
	if !s.requireStorefront(w, r) {
		return
	}
	uid := strings.TrimSpace(r.URL.Query().Get("collectaUserId"))
	if uid == "" {
		writeError(w, http.StatusBadRequest, map[string]any{"error": "login_obrigatorio"})
		return
	}
	all, err := s.Checkout.Orders.List()
	if err != nil {
		s.internalOrderError(w, "ler cofre", err)
		return
	}
	now := time.Now()
	cfg := s.cofreConfig()
	kept := keptOf(all, uid)
	art := s.listingArt()
	views := make([]vaultView, 0, len(kept))
	for _, o := range kept {
		views = append(views, s.vaultViewOf(o, now, art))
	}
	pix := vaultPix(kept)
	out := map[string]any{
		"enabled":            cfg.Enabled,
		"keepDays":           cfg.KeepDays,
		"warnDays":           cfg.WarnDays,
		"kinds":              cfg.Kinds(),
		"minOrderBRL":        cfg.MinOrderBRL,
		"freeShippingMinBRL": s.Checkout.FreeShippingMin,
		"pixBRL":             pix,
		"orders":             views,
	}
	if min := s.Checkout.FreeShippingMin; min > 0 && len(kept) > 0 {
		out["missingForFreeBRL"] = round2(math.Max(0, min-pix))
	}
	if o, ok := pendingVaultShip(all, uid, now); ok {
		out["pendingShip"] = map[string]any{"id": o.ID, "number": o.Number}
	}
	writeJSON(w, out)
}

// handleVaultQuote cota "Enviar meu cofre": POST /api/storefront/cofre/frete.
func (s *Server) handleVaultQuote(w http.ResponseWriter, r *http.Request) {
	if !s.requireStorefront(w, r) {
		return
	}
	var in struct {
		CollectaUserID string `json:"collectaUserId"`
		CEP            string `json:"cep"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10)).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, map[string]any{"error": "corpo_invalido"})
		return
	}
	cep := digits(in.CEP)
	if cep != "" && len(cep) != 8 {
		writeError(w, http.StatusBadRequest, map[string]any{"error": "cep inválido"})
		return
	}
	all, err := s.Checkout.Orders.List()
	if err != nil {
		s.internalOrderError(w, "ler cofre", err)
		return
	}
	kept := keptOf(all, strings.TrimSpace(in.CollectaUserID))
	if len(kept) == 0 {
		writeError(w, http.StatusConflict, map[string]any{"error": "cofre_vazio"})
		return
	}
	services, failed := s.quoteVault(r.Context(), cep, kept)
	writeJSON(w, withServices(map[string]any{"pixBRL": vaultPix(kept)}, services, failed))
}

// vaultShipInput é o pedido "Enviar meu cofre". Os números dos pedidos são os que a tela
// mostrou: se o cofre mudou (um pedido entrou ou saiu), o envio não sai.
type vaultShipInput struct {
	CollectaUserID string         `json:"collectaUserId"`
	Orders         []int          `json:"orders"`
	Buyer          orders.Buyer   `json:"buyer"`
	Address        orders.Address `json:"address"`
	Shipping       struct {
		ServiceID int     `json:"serviceID"`
		PriceBRL  float64 `json:"priceBRL"`
	} `json:"shipping"`
	PaymentMethod string `json:"paymentMethod"`
	BackURLBase   string `json:"backURLBase"`
	DeviceID      string `json:"deviceId"`
}

// handleVaultShip é o ENVIAR MEU COFRE: POST /api/storefront/cofre/enviar. Frete 0
// (grátis ou retirada) libera o cofre na hora; frete pago cria um pedido só do frete, pago
// pelo checkout de sempre (Pix ou cartão do Mercado Pago), e o cofre sai quando ele é pago.
func (s *Server) handleVaultShip(w http.ResponseWriter, r *http.Request) {
	if !s.requireStorefront(w, r) {
		return
	}
	var in vaultShipInput
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10)).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, map[string]any{"error": "corpo_invalido"})
		return
	}
	uid := strings.TrimSpace(in.CollectaUserID)
	if uid == "" {
		writeError(w, http.StatusBadRequest, map[string]any{"error": "login_obrigatorio"})
		return
	}
	method, ok := orders.ParsePaymentMethod(in.PaymentMethod)
	if !ok {
		writeError(w, http.StatusBadRequest, map[string]any{"error": "forma de pagamento inválida"})
		return
	}
	if method == orders.PaymentAny {
		method = orders.PaymentPix
	}
	if msg := validateBuyer(&in.Buyer); msg != "" {
		writeError(w, http.StatusBadRequest, map[string]any{"error": msg})
		return
	}
	pickup := in.Shipping.ServiceID == shipping.PickupServiceID
	if pickup {
		in.Address = orders.Address{}
	} else if in.Shipping.ServiceID < 0 {
		writeError(w, http.StatusBadRequest, map[string]any{"error": "entrega inválida"})
		return
	} else if msg := validateAddress(&in.Address); msg != "" {
		writeError(w, http.StatusBadRequest, map[string]any{"error": msg})
		return
	}
	if strings.EqualFold(in.Address.Recipient, in.Buyer.Name) {
		in.Address.Recipient = ""
	}
	all, err := s.Checkout.Orders.List()
	if err != nil {
		s.internalOrderError(w, "ler cofre", err)
		return
	}
	kept := keptOf(all, uid)
	if len(kept) == 0 {
		writeError(w, http.StatusConflict, map[string]any{"error": "cofre_vazio"})
		return
	}
	if !sameNumbers(numbersOf(kept), in.Orders) {
		writeError(w, http.StatusConflict, map[string]any{"error": "cofre_mudou", "orders": numbersOf(kept)})
		return
	}
	services, failed := s.quoteVault(r.Context(), in.Address.CEP, kept)
	var chosen *shipping.Service
	for i := range services {
		if services[i].ID == in.Shipping.ServiceID {
			chosen = &services[i]
			break
		}
	}
	if chosen == nil || math.Abs(chosen.PriceBRL-in.Shipping.PriceBRL) > 0.5 {
		writeError(w, http.StatusConflict, withServices(map[string]any{"error": "shipping_changed"}, services, failed))
		return
	}
	ship := orders.Shipping{
		ServiceID: chosen.ID, ServiceName: chosen.Name, Company: chosen.Company,
		PriceBRL: round2(chosen.PriceBRL), CostBRL: round2(chosen.PriceBRL), DeliveryDays: chosen.DeliveryDays,
	}
	if chosen.QuotedBRL > 0 {
		ship.CostBRL = round2(chosen.QuotedBRL)
	}
	if ship.PriceBRL == 0 {
		s.releaseVaultNow(w, uid, in, ship)
		return
	}
	s.createVaultShipOrder(w, r, uid, in, ship, method)
}

// releaseVaultNow libera o cofre sem pagamento (frete grátis ou retirada).
func (s *Server) releaseVaultNow(w http.ResponseWriter, uid string, in vaultShipInput, ship orders.Shipping) {
	if len(in.Orders) == 0 {
		writeError(w, http.StatusConflict, map[string]any{"error": "cofre_vazio"})
		return
	}
	var changed bool
	base := 0
	_, err := s.Checkout.Orders.TransactAll(orderIDByNumber(s, in.Orders[0]), func(o *orders.Order, others []*orders.Order) error {
		group := keptPointers(append([]*orders.Order{o}, others...), uid)
		if !sameNumbers(pointerNumbers(group), in.Orders) {
			changed = true
			return errors.New("cofre_mudou")
		}
		base = releaseKept(group, ship, in.Address, time.Now())
		return nil
	})
	if changed || errors.Is(err, orders.ErrNotFound) {
		writeError(w, http.StatusConflict, map[string]any{"error": "cofre_mudou"})
		return
	}
	if err != nil {
		s.internalOrderError(w, "liberar cofre", err)
		return
	}
	writeJSON(w, map[string]any{"released": true, "order": base})
}

// createVaultShipOrder grava o pedido só do frete e abre o pagamento, como o checkout.
// O pedido de frete anterior da mesma conta ainda sem pagar é trocado por este.
func (s *Server) createVaultShipOrder(w http.ResponseWriter, r *http.Request, uid string, in vaultShipInput, ship orders.Shipping, method orders.PaymentMethod) {
	if s.Checkout.Gateway == nil {
		writeError(w, http.StatusServiceUnavailable, map[string]any{"error": errCheckoutUnavailable})
		return
	}
	var conflict bool
	replaces := func(o orders.Order) bool {
		return o.VaultShip != nil && o.CollectaUserID == uid && o.MP.SiteCardOpen == nil
	}
	order, superseded, err := s.Checkout.Orders.CreateReplacing(replaces, "trocado por um novo envio do cofre", func(_ map[string]int, existing []orders.Order) (orders.Order, error) {
		if !sameNumbers(numbersOf(keptOf(existing, uid)), in.Orders) {
			conflict = true
			return orders.Order{}, errors.New("cofre_mudou")
		}
		return orders.Order{
			Lines:          []orders.Line{},
			Buyer:          in.Buyer,
			Address:        in.Address,
			Shipping:       ship,
			Totals:         orders.Totals{ShippingBRL: ship.PriceBRL, TotalBRL: ship.PriceBRL},
			CollectaUserID: uid,
			PaymentMethod:  method,
			VaultShip:      &orders.VaultShip{Orders: slices.Clone(in.Orders), Shipping: ship},
		}, nil
	})
	if conflict {
		writeError(w, http.StatusConflict, map[string]any{"error": "cofre_mudou"})
		return
	}
	if err != nil {
		s.internalOrderError(w, "gravar envio do cofre", err)
		return
	}
	s.cancelPixLater(r.Context(), superseded...)
	site := strings.TrimRight(in.BackURLBase, "/")
	if site == "" {
		site = strings.TrimRight(s.Checkout.SiteURL, "/")
	}
	apiURL := strings.TrimRight(s.Checkout.APIURL, "/")
	items := preferenceItems(order, apiURL)
	payer := s.preferencePayer(order)
	deviceID := cleanDeviceID(in.DeviceID)
	notificationURL := apiURL + "/api/orders/mp-webhook"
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
		Installments:    1,
	})
	if err != nil {
		s.abandonOrder(r.Context(), order, err.Error())
		writeError(w, http.StatusBadGateway, map[string]any{"error": "pagamento indisponível no momento"})
		return
	}
	saved, err := attachPreference(s.Checkout.Orders, order.ID, pref)
	if err != nil {
		s.abandonOrder(r.Context(), order, "falha ao gravar a preferência MP")
		s.internalOrderError(w, fmt.Sprintf("gravar preferência pedido #%d", order.Number), err)
		return
	}
	order = s.createSitePix(r.Context(), saved, items, payer, deviceID, notificationURL)
	writeJSON(w, s.orderCreated(order, site))
}

// settleVaultShip libera o cofre quando o frete do envio é pago (dentro do applyPayment,
// na mesma trava). Pedido que já saiu do cofre por outro envio fica de fora, com nota.
func settleVaultShip(o *orders.Order, others []*orders.Order, now time.Time) {
	if o.VaultShip == nil || o.Status != orders.StatusPaid {
		return
	}
	group := make([]*orders.Order, 0, len(o.VaultShip.Orders))
	for _, n := range others {
		if slices.Contains(o.VaultShip.Orders, n.Number) && n.CollectaUserID == o.CollectaUserID && n.Status == orders.StatusVault && n.Kept() {
			group = append(group, n)
		}
	}
	if len(group) == 0 {
		o.Notes = appendNote(o.Notes, "frete do cofre pago, mas os pedidos já tinham saído do cofre: conferir o estorno")
		return
	}
	if len(group) < len(o.VaultShip.Orders) {
		o.Notes = appendNote(o.Notes, "parte do cofre já tinha saído: o frete leva só os pedidos que ainda estavam guardados")
	}
	base := releaseKept(group, o.VaultShip.Shipping, o.Address, now)
	// O pedido do frete vira carona do pedido base: o painel mostra um envio só.
	o.Shipping = orders.Shipping{
		ServiceID: shipping.JoinServiceID, ServiceName: shipping.Join().Name, Company: fmt.Sprintf("pedido #%d", base),
		PriceBRL: o.VaultShip.Shipping.PriceBRL, JoinOrder: base, DeliveryDays: o.VaultShip.Shipping.DeliveryDays,
	}
}

// releaseKept tira os pedidos do cofre para um envio só. O mais antigo é o pedido base:
// leva o endereço e a entrega escolhida (o custo do frete fica nele; o valor pago, no
// pedido do frete). Os outros vão juntos com ele, como "Juntar com outro pedido". Todos
// voltam a pago e entram na fila de envio. Devolve o número do base.
func releaseKept(group []*orders.Order, ship orders.Shipping, addr orders.Address, now time.Time) int {
	slices.SortFunc(group, func(a, b *orders.Order) int { return a.Number - b.Number })
	base := group[0]
	for i, o := range group {
		o.Status = orders.StatusPaid
		o.Address = addr
		o.Vault.ShipOrder = base.Number
		o.Vault.ReleasedAt = now
		o.UpdatedAt = now
		if i == 0 {
			o.Shipping = ship
			o.Shipping.PriceBRL = 0
			continue
		}
		o.Shipping = orders.Shipping{
			ServiceID: shipping.JoinServiceID, ServiceName: shipping.Join().Name, Company: fmt.Sprintf("pedido #%d", base.Number),
			JoinOrder: base.Number, DeliveryDays: ship.DeliveryDays,
		}
	}
	return base.Number
}

func keptPointers(all []*orders.Order, uid string) []*orders.Order {
	out := make([]*orders.Order, 0)
	for _, o := range all {
		if o.CollectaUserID == uid && o.Status == orders.StatusVault && o.Kept() {
			out = append(out, o)
		}
	}
	return out
}

func pointerNumbers(group []*orders.Order) []int {
	out := make([]int, 0, len(group))
	for _, o := range group {
		out = append(out, o.Number)
	}
	return out
}

func numbersOf(all []orders.Order) []int {
	out := make([]int, 0, len(all))
	for _, o := range all {
		out = append(out, o.Number)
	}
	return out
}

func sameNumbers(a, b []int) bool {
	x, y := slices.Clone(a), slices.Clone(b)
	slices.Sort(x)
	slices.Sort(y)
	return slices.Equal(x, y)
}

func orderIDByNumber(s *Server, number int) string {
	all, err := s.Checkout.Orders.List()
	if err != nil {
		return ""
	}
	for _, o := range all {
		if o.Number == number {
			return o.ID
		}
	}
	return ""
}

// adminVault é um cofre no painel: os pedidos guardados de um cliente.
type adminVault struct {
	CollectaUserID string      `json:"collectaUserId"`
	Name           string      `json:"name"`
	Place          string      `json:"place"`
	PixBRL         float64     `json:"pixBRL"`
	Until          time.Time   `json:"until,omitzero"`
	DaysKept       int         `json:"daysKept"`
	Warning        int         `json:"warning,omitempty"`
	Overdue        bool        `json:"overdue,omitempty"`
	Orders         []vaultView `json:"orders"`
}

// handleAdminVaults é a fila "Cofres" do painel: GET /api/cofres. Vencidos primeiro,
// depois a data limite mais próxima.
func (s *Server) handleAdminVaults(w http.ResponseWriter, r *http.Request) {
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
	byUser := map[string]*adminVault{}
	order := make([]string, 0)
	for _, o := range all {
		if o.Status != orders.StatusVault || !o.Kept() {
			continue
		}
		v, ok := byUser[o.CollectaUserID]
		if !ok {
			v = &adminVault{CollectaUserID: o.CollectaUserID, Name: o.Buyer.Name, Orders: []vaultView{}}
			byUser[o.CollectaUserID] = v
			order = append(order, o.CollectaUserID)
		}
		view := s.vaultViewOf(o, now, art)
		v.Orders = append(v.Orders, view)
		v.PixBRL = round2(v.PixBRL + view.PixBRL)
		if v.Place == "" {
			v.Place = o.Vault.Place
		}
		if !view.Until.IsZero() && (v.Until.IsZero() || view.Until.Before(v.Until)) {
			v.Until = view.Until
		}
		v.DaysKept = max(v.DaysKept, view.DaysKept)
		v.Warning = max(v.Warning, view.Warning)
		v.Overdue = v.Overdue || view.Overdue
	}
	out := make([]adminVault, 0, len(order))
	for _, uid := range order {
		v := byUser[uid]
		slices.SortFunc(v.Orders, func(a, b vaultView) int { return a.Number - b.Number })
		out = append(out, *v)
	}
	slices.SortStableFunc(out, func(a, b adminVault) int {
		if a.Overdue != b.Overdue {
			if a.Overdue {
				return -1
			}
			return 1
		}
		return a.Until.Compare(b.Until)
	})
	cfg := s.cofreConfig()
	writeJSON(w, map[string]any{"vaults": out, "enabled": cfg.Enabled, "keepDays": cfg.KeepDays, "warnDays": cfg.WarnDays})
}

// handleAdminVaultPlace grava o "local" do cofre de um cliente: PATCH /api/cofres/local.
// Texto livre, sem lista e sem padrão; vale para todos os pedidos guardados dele.
func (s *Server) handleAdminVaultPlace(w http.ResponseWriter, r *http.Request) {
	if !s.requireAdmin(w, r) {
		return
	}
	var in struct {
		CollectaUserID string `json:"collectaUserId"`
		Place          string `json:"place"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10)).Decode(&in); err != nil {
		http.Error(w, "corpo inválido", http.StatusBadRequest)
		return
	}
	place := strings.Join(strings.Fields(in.Place), " ")
	if utf8.RuneCountInString(place) > maxPlaceLen {
		http.Error(w, fmt.Sprintf("o local tem no máximo %d letras", maxPlaceLen), http.StatusBadRequest)
		return
	}
	uid := strings.TrimSpace(in.CollectaUserID)
	id := ""
	if all, err := s.Checkout.Orders.List(); err == nil {
		if kept := keptOf(all, uid); len(kept) > 0 {
			id = kept[0].ID
		}
	}
	if uid == "" || id == "" {
		http.Error(w, "esse cofre não tem mais pedido guardado: atualize a página", http.StatusConflict)
		return
	}
	n := 0
	_, err := s.Checkout.Orders.TransactAll(id, func(o *orders.Order, others []*orders.Order) error {
		for _, k := range keptPointers(append([]*orders.Order{o}, others...), uid) {
			k.Vault.Place = place
			n++
		}
		return nil
	})
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{"place": place, "orders": n})
}

func (s *Server) cofreRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/storefront/cofre", s.handleVaultGet)
	mux.HandleFunc("POST /api/storefront/cofre/frete", s.handleVaultQuote)
	mux.HandleFunc("POST /api/storefront/cofre/enviar", s.handleVaultShip)
	mux.HandleFunc("GET /api/cofres", s.handleAdminVaults)
	mux.HandleFunc("PATCH /api/cofres/local", s.handleAdminVaultPlace)
}
