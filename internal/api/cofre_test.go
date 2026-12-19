package api

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"reflect"
	"testing"
	"time"

	"opdeals/internal/cofre"
	"opdeals/internal/kits"
	"opdeals/internal/logx"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/shipping"
	"opdeals/internal/trades"
)

const vaultUser = "conta-1"

type vaultFixture struct {
	*checkoutFixture
	zoroSKU   string
	sealedSKU string
	packID    string
	payID     int64
}

// vaultServer é o checkout de teste com o cofre ligado, frete grátis a partir de R$ 300,
// uma carta de R$ 80 e um selado de R$ 30, além da Teach de R$ 250 do checkoutServer.
func vaultServer(t *testing.T) *vaultFixture {
	t.Helper()
	f := checkoutServer(t)
	cfg := cofre.Default
	cfg.Enabled = true
	f.s.Cofre = &cfg
	f.s.Checkout.FreeShippingMin = 300
	zoro, err := f.store.Add(trades.Trade{Number: "OP01-025", Name: "Zoro", Set: "OP01", Qty: 3, BuyBRL: 40, BuyDate: "2026-09-01", Status: "holding"})
	if err != nil {
		t.Fatal(err)
	}
	pack, err := f.store.Add(trades.Trade{Kind: "sealed", Name: "(JAP) Booster 30 Anos", Set: "SEALED", Qty: 6, BuyBRL: 15, BuyDate: "2026-10-01", Status: "holding"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.store.SetListings(map[string]trades.Listing{
		zoro.ID: {AskBRL: 80, Listed: true},
		pack.ID: {AskBRL: 30, Listed: true},
	}); err != nil {
		t.Fatal(err)
	}
	return &vaultFixture{checkoutFixture: f, zoroSKU: trades.SKU("onepiece", zoro), sealedSKU: trades.SKU("onepiece", pack), packID: pack.ID, payID: 900}
}

func vaultLine(sku string, qty int, unitCents int64) map[string]interface{} {
	return map[string]interface{}{"sku": sku, "qty": qty, "unitCents": unitCents}
}

func (f *vaultFixture) quote(t *testing.T, uid, cep string, lines ...map[string]interface{}) []shipping.Service {
	t.Helper()
	rec := f.do(t, http.MethodPost, "/api/shipping/quote", map[string]interface{}{"cep": cep, "lines": lines, "collectaUserId": uid}, storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("cotação: %d %s", rec.Code, rec.Body)
	}
	var out struct {
		Services []shipping.Service `json:"services"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out.Services
}

func hasService(list []shipping.Service, id int) bool {
	for _, sv := range list {
		if sv.ID == id {
			return true
		}
	}
	return false
}

// pay aprova o pagamento do pedido pelo aviso do Mercado Pago, como no checkout.
func (f *vaultFixture) pay(t *testing.T, id string) orders.Order {
	t.Helper()
	o, err := f.s.Checkout.Orders.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	f.payID++
	f.gw.mu.Lock()
	f.gw.payments[f.payID] = mercadopago.Payment{ID: f.payID, Status: "approved", ExternalReference: id, AmountBRL: o.Totals.TotalBRL, Method: "pix"}
	f.gw.mu.Unlock()
	f.notify(t, f.payID)
	o, err = f.s.Checkout.Orders.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	return o
}

// buy compra as linhas com "Guardar no meu cofre" e paga.
func (f *vaultFixture) buy(t *testing.T, lines ...map[string]interface{}) orders.Order {
	t.Helper()
	body := validOrderBody(1, 0)
	body["lines"] = lines
	body["collectaUserId"] = vaultUser
	body["shipping"] = map[string]interface{}{"serviceID": shipping.VaultServiceID, "priceBRL": 0}
	rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("compra no cofre: %d %s", rec.Code, rec.Body)
	}
	var out struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return f.pay(t, out.ID)
}

type vaultReply struct {
	Enabled           bool        `json:"enabled"`
	KeepDays          int         `json:"keepDays"`
	WarnDays          []int       `json:"warnDays"`
	Kinds             []string    `json:"kinds"`
	MinOrderBRL       float64     `json:"minOrderBRL"`
	PixBRL            float64     `json:"pixBRL"`
	MissingForFreeBRL float64     `json:"missingForFreeBRL"`
	Orders            []vaultView `json:"orders"`
	PendingShip       *struct {
		ID     string `json:"id"`
		Number int    `json:"number"`
	} `json:"pendingShip"`
}

func (f *vaultFixture) vault(t *testing.T) vaultReply {
	t.Helper()
	rec := f.do(t, http.MethodGet, "/api/storefront/cofre?collectaUserId="+vaultUser, nil, storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("cofre: %d %s", rec.Code, rec.Body)
	}
	var out vaultReply
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func (f *vaultFixture) vaultQuote(t *testing.T, cep string) []shipping.Service {
	t.Helper()
	rec := f.do(t, http.MethodPost, "/api/storefront/cofre/frete", map[string]string{"collectaUserId": vaultUser, "cep": cep}, storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("frete do cofre: %d %s", rec.Code, rec.Body)
	}
	var out struct {
		Services []shipping.Service `json:"services"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out.Services
}

func (f *vaultFixture) ship(t *testing.T, numbers []int, serviceID int, price float64) *httptest.ResponseRecorder {
	t.Helper()
	body := validOrderBody(1, 0)
	delete(body, "lines")
	body["collectaUserId"] = vaultUser
	body["orders"] = numbers
	body["paymentMethod"] = "pix"
	body["shipping"] = map[string]interface{}{"serviceID": serviceID, "priceBRL": price}
	return f.do(t, http.MethodPost, "/api/storefront/cofre/enviar", body, storefrontHeaders())
}

func mustGet(t *testing.T, f *vaultFixture, id string) orders.Order {
	t.Helper()
	o, err := f.s.Checkout.Orders.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	return o
}

func TestVaultOffKeepsCheckout(t *testing.T) {
	f := vaultServer(t)
	f.s.Cofre = nil // cofre.Default: desligado
	if got := f.quote(t, vaultUser, "04538132", vaultLine(teachSKU, 1, 25000)); hasService(got, shipping.VaultServiceID) {
		t.Fatalf("desligado, a cotação não mostra o cofre: %+v", got)
	}
	body := validOrderBody(1, 25000)
	body["collectaUserId"] = vaultUser
	body["shipping"] = map[string]interface{}{"serviceID": shipping.VaultServiceID, "priceBRL": 0}
	if rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders()); rec.Code != http.StatusConflict {
		t.Fatalf("desligado, o pedido com cofre é recusado: %d %s", rec.Code, rec.Body)
	}
	if v := f.vault(t); v.Enabled || len(v.Orders) != 0 || !reflect.DeepEqual(v.Kinds, []string{"single", "sealed"}) {
		t.Fatalf("cofre desligado = %+v", v)
	}
}

func TestVaultOfferOnlyLoggedIn(t *testing.T) {
	f := vaultServer(t)
	got := f.quote(t, vaultUser, "04538132", vaultLine(f.zoroSKU, 1, 8000), vaultLine(f.sealedSKU, 1, 3000))
	at, pickup := -1, -1
	for i, sv := range got {
		switch sv.ID {
		case shipping.VaultServiceID:
			at = i
			if sv.PriceBRL != 0 || sv.Name != "Guardar no meu cofre" {
				t.Fatalf("opção do cofre = %+v", sv)
			}
		case shipping.PickupServiceID:
			pickup = i
		}
	}
	if at < 0 || pickup < 0 || at > pickup {
		t.Fatalf("cofre antes da retirada: %+v", got)
	}
	if got := f.quote(t, "", "04538132", vaultLine(f.zoroSKU, 1, 8000)); hasService(got, shipping.VaultServiceID) {
		t.Fatal("sem login não há cofre")
	}
}

func TestVaultPaidOrderIsKept(t *testing.T) {
	f := vaultServer(t)
	before := time.Now()
	o := f.buy(t, vaultLine(teachSKU, 1, 25000))
	if o.Status != orders.StatusVault || !o.Kept() || o.Address != (orders.Address{}) {
		t.Fatalf("pedido pago para o cofre = %+v", o)
	}
	if o.PaidAt.Before(before) || !o.Vault.Until.Equal(o.PaidAt.AddDate(0, 0, 60)) || o.Vault.PixBRL != 250 {
		t.Fatalf("data limite = %+v pago %v", o.Vault, o.PaidAt)
	}
	if o.Totals.ShippingBRL != 0 || o.Totals.TotalBRL != 250 {
		t.Fatalf("o cofre não cobra frete: %+v", o.Totals)
	}
	if sold := f.soldTrades(t); len(sold) == 0 {
		t.Fatal("o estoque sai na compra, como no pedido pago")
	}
	pub, _ := f.public(t, o.ID)
	if pub.Status != orders.StatusVault || !pub.VaultUntil.Equal(o.Vault.Until) {
		t.Fatalf("página do pedido = %+v", pub)
	}
	v := f.vault(t)
	if !v.Enabled || v.KeepDays != 60 || len(v.Orders) != 1 || v.PixBRL != 250 || v.MissingForFreeBRL != 50 || !reflect.DeepEqual(v.Kinds, []string{"single", "sealed"}) {
		t.Fatalf("/conta/cofre = %+v", v)
	}
	if v.Orders[0].Warning != 0 || v.Orders[0].Overdue || v.Orders[0].ItemCount != 1 {
		t.Fatalf("pedido no cofre = %+v", v.Orders[0])
	}
}

// GET /cofre manda os tipos que cabem, lidos de internal/cofre: a caixa do carrinho do
// site usa esta lista e não guarda cópia da regra.
func TestVaultKindsComeFromConfig(t *testing.T) {
	f := vaultServer(t)
	if v := f.vault(t); !reflect.DeepEqual(v.Kinds, []string{"single", "sealed"}) {
		t.Fatalf("kinds = %v", v.Kinds)
	}
	cfg := *f.s.Cofre
	cfg.Sealed = false
	f.s.Cofre = &cfg
	if v := f.vault(t); !reflect.DeepEqual(v.Kinds, []string{"single"}) {
		t.Fatalf("Sealed false: kinds = %v", v.Kinds)
	}
	if got := f.quote(t, vaultUser, "04538132", vaultLine(f.sealedSKU, 1, 3000)); hasService(got, shipping.VaultServiceID) {
		t.Fatal("Sealed false: selado não vai ao cofre")
	}
}

// O mínimo do cofre vai ao site do mesmo cofre.Config que decide a cotação: abaixo dele
// o servidor não oferece o cofre, a partir dele oferece. A conta é pelos itens no Pix.
func TestVaultMinOrderComesFromConfig(t *testing.T) {
	f := vaultServer(t)
	if v := f.vault(t); v.MinOrderBRL != 0 {
		t.Fatalf("minOrderBRL = %v, quero 0", v.MinOrderBRL)
	}
	cfg := *f.s.Cofre
	cfg.MinOrderBRL = 1000
	f.s.Cofre = &cfg
	if v := f.vault(t); v.MinOrderBRL != 1000 {
		t.Fatalf("minOrderBRL = %v, quero 1000", v.MinOrderBRL)
	}
	if got := f.quote(t, vaultUser, "04538132", vaultLine(f.zoroSKU, 1, 8000)); hasService(got, shipping.VaultServiceID) {
		t.Fatal("abaixo do mínimo: o cofre não pode aparecer")
	}
	cfg.MinOrderBRL = 50
	if v := f.vault(t); v.MinOrderBRL != 50 {
		t.Fatalf("minOrderBRL = %v, quero 50", v.MinOrderBRL)
	}
	if got := f.quote(t, vaultUser, "04538132", vaultLine(f.zoroSKU, 1, 8000)); !hasService(got, shipping.VaultServiceID) {
		t.Fatal("a partir do mínimo: o cofre tem que aparecer")
	}
}

// O kit tem o tipo do produto base: kit de selado chega ao pedido como "sealed" e cabe no
// cofre; kit de acessório chega como "accessory" e, com acessório no carrinho, o cofre
// some da cotação.
func TestVaultKitIsSealedAccessoryIsNot(t *testing.T) {
	f := vaultServer(t)
	f.s.Kits = kits.NewStore(filepath.Join(t.TempDir(), "kits.json"))
	acc := trades.NewStore(filepath.Join(t.TempDir(), "accessories.json"), logx.New(io.Discard))
	f.s.accessories = acc
	sleeves, err := acc.Add(trades.Trade{Kind: trades.KindAccessory, Name: "Sleeves", Set: "ACESSORIO", Qty: 6, BuyBRL: 25, BuyDate: "2026-10-01", Status: "holding"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := acc.SetListings(map[string]trades.Listing{sleeves.ID: {AskBRL: 50, Listed: true}}); err != nil {
		t.Fatal(err)
	}
	kit := func(tradeID string, units int, ask float64) kitView {
		t.Helper()
		rec := f.do(t, http.MethodPost, "/api/kits", map[string]interface{}{"tradeID": tradeID, "units": units, "askBRL": ask, "listed": true}, adminHeaders)
		if rec.Code != http.StatusOK {
			t.Fatalf("criar kit: %d %s", rec.Code, rec.Body)
		}
		var out kitView
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	packKit := kit(f.packID, 3, 80)
	sleevesKit := kit(sleeves.ID, 2, 90)
	accSKU := trades.SKU(accessoryGameID, sleeves)

	if got := f.quote(t, vaultUser, "04538132", vaultLine(packKit.SKU, 1, 8000)); !hasService(got, shipping.VaultServiceID) {
		t.Fatalf("kit de selado cabe no cofre: %+v", got)
	}
	o := f.buy(t, vaultLine(packKit.SKU, 1, 8000))
	if o.Status != orders.StatusVault || len(o.Lines) != 1 || o.Lines[0].Kind != "sealed" || o.Lines[0].Units != 3 {
		t.Fatalf("pedido do kit = status %s, linhas %+v", o.Status, o.Lines)
	}

	for name, lines := range map[string][]map[string]interface{}{
		"carta e acessório":         {vaultLine(f.zoroSKU, 1, 8000), vaultLine(accSKU, 1, 5000)},
		"kit de acessório":          {vaultLine(sleevesKit.SKU, 1, 9000)},
		"kit de selado e acessório": {vaultLine(packKit.SKU, 1, 8000), vaultLine(accSKU, 1, 5000)},
	} {
		got := f.quote(t, vaultUser, "04538132", lines...)
		if len(got) == 0 || hasService(got, shipping.VaultServiceID) {
			t.Errorf("%s: sem cofre, com as outras entregas: %+v", name, got)
		}
	}
}

func TestVaultWarningsAndOverdueOnScreen(t *testing.T) {
	f := vaultServer(t)
	o := f.buy(t, vaultLine(teachSKU, 1, 25000))
	setPaid := func(daysAgo int) {
		t.Helper()
		if _, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) {
			x.PaidAt = time.Now().Add(-time.Duration(daysAgo)*24*time.Hour - time.Hour)
			x.Vault.Until = x.PaidAt.AddDate(0, 0, 60)
		}); err != nil {
			t.Fatal(err)
		}
	}
	setPaid(45)
	if v := f.vault(t); v.Orders[0].Warning != 45 || v.Orders[0].Overdue {
		t.Fatalf("dia 45 = %+v", v.Orders[0])
	}
	setPaid(55)
	if v := f.vault(t); v.Orders[0].Warning != 55 {
		t.Fatalf("dia 55 = %+v", v.Orders[0])
	}
	setPaid(61)
	rec := f.do(t, http.MethodGet, "/api/cofres", nil, adminHeaders)
	if rec.Code != http.StatusOK {
		t.Fatalf("painel: %d %s", rec.Code, rec.Body)
	}
	var panel struct {
		Vaults []adminVault `json:"vaults"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &panel); err != nil {
		t.Fatal(err)
	}
	if len(panel.Vaults) != 1 || !panel.Vaults[0].Overdue || panel.Vaults[0].DaysKept != 61 || panel.Vaults[0].Name != "Ana Souza" {
		t.Fatalf("painel = %+v", panel.Vaults)
	}
	// O aviso fica na tela: nenhuma mensagem sai por isso (não há código de envio no cofre).
}

func TestVaultFreeShippingReleasesAtOnce(t *testing.T) {
	f := vaultServer(t)
	a := f.buy(t, vaultLine(teachSKU, 1, 25000))
	b := f.buy(t, vaultLine(f.sealedSKU, 3, 3000))
	got := f.vaultQuote(t, "04538132")
	if hasService(got, shipping.JoinServiceID) || hasService(got, shipping.VaultServiceID) || !hasService(got, shipping.PickupServiceID) {
		t.Fatalf("frete do cofre = %+v", got)
	}
	if got[0].ID != 17 || got[0].PriceBRL != 0 || got[0].QuotedBRL != 12 {
		t.Fatalf("R$ 340 no Pix: o frete mais barato sai grátis, como no checkout: %+v", got[0])
	}
	rec := f.ship(t, []int{a.Number, b.Number}, 17, 0)
	if rec.Code != http.StatusOK {
		t.Fatalf("enviar: %d %s", rec.Code, rec.Body)
	}
	var out struct {
		Released bool `json:"released"`
		Order    int  `json:"order"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	if !out.Released || out.Order != a.Number {
		t.Fatalf("resposta = %s", rec.Body)
	}
	base, rider := mustGet(t, f, a.ID), mustGet(t, f, b.ID)
	if base.Status != orders.StatusPaid || base.Kept() || base.Shipping.ServiceID != 17 || base.Shipping.PriceBRL != 0 || base.Shipping.CostBRL != 12 || base.Address.CEP == "" {
		t.Fatalf("pedido base = %+v", base)
	}
	if rider.Status != orders.StatusPaid || rider.Shipping.ServiceID != shipping.JoinServiceID || rider.Shipping.JoinOrder != a.Number || rider.Vault.ShipOrder != a.Number {
		t.Fatalf("pedido junto = %+v", rider)
	}
	if v := f.vault(t); len(v.Orders) != 0 {
		t.Fatalf("o cofre esvaziou: %+v", v)
	}
	if len(f.gw.prefs) != 2 {
		t.Fatalf("frete grátis não abre pagamento: %d preferências", len(f.gw.prefs))
	}
}

func TestVaultPackageIsTheCheckoutPackage(t *testing.T) {
	f := vaultServer(t)
	f.buy(t, vaultLine(f.zoroSKU, 1, 8000))
	got := f.vaultQuote(t, "04538132")
	cards := f.quoter.products
	f.quote(t, vaultUser, "04538132", vaultLine(f.zoroSKU, 1, 8000))
	if !reflect.DeepEqual(cards, f.quoter.products) {
		t.Fatalf("R$ 80 só de cartas: cofre %+v, checkout %+v", cards, f.quoter.products)
	}
	if got[0].PriceBRL != 12 {
		t.Fatalf("R$ 80 paga o frete: %+v", got[0])
	}
	f.buy(t, vaultLine(f.sealedSKU, 1, 3000))
	f.vaultQuote(t, "04538132")
	mixed := f.quoter.products
	f.quote(t, vaultUser, "04538132", vaultLine(f.zoroSKU, 1, 8000), vaultLine(f.sealedSKU, 1, 3000))
	if !reflect.DeepEqual(mixed, f.quoter.products) {
		t.Fatalf("R$ 80 + 1 selado: cofre %+v, checkout %+v", mixed, f.quoter.products)
	}
	if reflect.DeepEqual(cards, mixed) {
		t.Fatalf("o selado muda o pacote: %+v", mixed)
	}
}

func TestVaultPaidShippingReleasesOnPayment(t *testing.T) {
	f := vaultServer(t)
	a := f.buy(t, vaultLine(f.zoroSKU, 1, 8000))
	rec := f.ship(t, []int{a.Number}, 17, 12)
	if rec.Code != http.StatusOK {
		t.Fatalf("enviar: %d %s", rec.Code, rec.Body)
	}
	var out struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	freight := mustGet(t, f, out.ID)
	if freight.VaultShip == nil || len(freight.Lines) != 0 || freight.Totals.TotalBRL != 12 || freight.Status != orders.StatusPending {
		t.Fatalf("pedido do frete = %+v", freight)
	}
	if v := f.vault(t); len(v.Orders) != 1 || v.PendingShip == nil || v.PendingShip.ID != out.ID {
		t.Fatalf("antes de pagar, o cofre segue cheio: %+v", v)
	}
	if !mustGet(t, f, a.ID).Kept() {
		t.Fatal("o cofre só sai com o frete pago")
	}
	freight = f.pay(t, out.ID)
	base := mustGet(t, f, a.ID)
	if base.Status != orders.StatusPaid || base.Kept() || base.Shipping.ServiceID != 17 || base.Address.CEP == "" {
		t.Fatalf("pedido liberado = %+v", base)
	}
	if freight.Status != orders.StatusPaid || freight.Shipping.ServiceID != shipping.JoinServiceID || freight.Shipping.JoinOrder != a.Number || freight.Shipping.PriceBRL != 12 {
		t.Fatalf("frete pago vira carona do base = %+v", freight.Shipping)
	}
	pub, _ := f.public(t, out.ID)
	if len(pub.VaultShip) != 1 || pub.VaultShip[0] != a.Number {
		t.Fatalf("página do frete = %+v", pub)
	}
}

func TestVaultChangedRefusesShip(t *testing.T) {
	f := vaultServer(t)
	a := f.buy(t, vaultLine(f.zoroSKU, 1, 8000))
	f.buy(t, vaultLine(f.sealedSKU, 1, 3000))
	rec := f.ship(t, []int{a.Number}, 17, 12)
	if rec.Code != http.StatusConflict {
		t.Fatalf("o cofre mudou: %d %s", rec.Code, rec.Body)
	}
	var out map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	if out["error"] != "cofre_mudou" {
		t.Fatalf("erro = %v", out)
	}
	if rec := f.do(t, http.MethodPost, "/api/storefront/cofre/frete", map[string]string{"collectaUserId": "outra", "cep": "04538132"}, storefrontHeaders()); rec.Code != http.StatusConflict {
		t.Fatalf("cofre vazio: %d", rec.Code)
	}
}

func TestVaultPlaceIsFreeTextPerCustomer(t *testing.T) {
	f := vaultServer(t)
	a := f.buy(t, vaultLine(f.zoroSKU, 1, 8000))
	if a.Vault.Place != "" {
		t.Fatalf("sem valor padrão: %q", a.Vault.Place)
	}
	rec := f.do(t, http.MethodPatch, "/api/cofres/local", map[string]string{"collectaUserId": vaultUser, "place": "  Gaveta   A, caixa 3 "}, adminHeaders)
	if rec.Code != http.StatusOK {
		t.Fatalf("local: %d %s", rec.Code, rec.Body)
	}
	if got := mustGet(t, f, a.ID).Vault.Place; got != "Gaveta A, caixa 3" {
		t.Fatalf("local = %q", got)
	}
	b := f.buy(t, vaultLine(f.sealedSKU, 1, 3000))
	if b.Vault.Place != "Gaveta A, caixa 3" {
		t.Fatalf("o pedido novo vai ao mesmo local: %q", b.Vault.Place)
	}
	long := make([]byte, maxPlaceLen+1)
	for i := range long {
		long[i] = 'x'
	}
	if rec := f.do(t, http.MethodPatch, "/api/cofres/local", map[string]string{"collectaUserId": vaultUser, "place": string(long)}, adminHeaders); rec.Code != http.StatusBadRequest {
		t.Fatalf("local longo: %d", rec.Code)
	}
	if rec := f.do(t, http.MethodPatch, "/api/cofres/local", map[string]string{"collectaUserId": vaultUser, "place": "x"}, nil); rec.Code == http.StatusOK {
		t.Fatal("local só com o painel")
	}
}

func TestVaultPanelTransitions(t *testing.T) {
	f := vaultServer(t)
	a := f.buy(t, vaultLine(f.zoroSKU, 1, 8000))
	if rec := f.do(t, http.MethodPatch, "/api/orders/"+a.ID, map[string]string{"status": "shipped"}, adminHeaders); rec.Code == http.StatusOK {
		t.Fatal("guardado não vai a enviado pelo painel: fica sem endereço")
	}
	if rec := f.do(t, http.MethodPatch, "/api/orders/"+a.ID, map[string]string{"status": "delivered"}, adminHeaders); rec.Code != http.StatusOK {
		t.Fatalf("retirada na loja: %d %s", rec.Code, rec.Body)
	}
	if o := mustGet(t, f, a.ID); o.Kept() || o.Status != orders.StatusDelivered {
		t.Fatalf("retirado = %+v", o)
	}
	if v := f.vault(t); len(v.Orders) != 0 {
		t.Fatal("retirado sai do cofre")
	}
}
