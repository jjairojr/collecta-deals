package api

import (
	"encoding/json"
	"io"
	"net/http"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"opdeals/internal/kits"
	"opdeals/internal/logx"
	"opdeals/internal/orders"
	"opdeals/internal/promos"
	"opdeals/internal/purchases"
	"opdeals/internal/trades"
)

// Lote 177: cupom só nas novidades. Novidade conta da entrega (deliveredAt),
// não do cadastro. No fixture, o Teach é marcado entregue agora.
const (
	luffySKU = "single|onepiece|luffy|op01-001||" // comprado há 10 dias, entregue há 47h59: novidade
	zoroSKU  = "single|onepiece|zoro|op01-025||"  // entregue há 48h01: não é
	namiSKU  = "single|onepiece|nami|op01-016||"  // reposição: lote vendido entregue há 10 dias e lote novo entregue agora
	robinSKU = "single|onepiece|robin|op01-017||" // lote antigo entregue sem deliveredAt e lote novo entregue agora
	usoppSKU = "single|onepiece|usopp|op01-004||" // cadastrado agora, ainda não entregue
)

func novidadesServer(t *testing.T, card bool) *checkoutFixture {
	t.Helper()
	var f *checkoutFixture
	if card {
		f, _ = cardServer(t, true, "APP_USR-pub")
	} else {
		f = checkoutServer(t)
	}
	now := time.Now()
	lot := func(name, number string, bought time.Duration, delivered *time.Duration, ask, cardBRL float64, status string) trades.Trade {
		t := trades.Trade{
			ID: name + "-" + status + "-" + bought.String(), Number: number, Name: name, Set: "OP01", Qty: 3, BuyBRL: 10,
			AskBRL: ask, CardBRL: cardBRL, Listed: status == "holding", Status: status,
			CreatedAt: now.Add(-bought), UpdatedAt: now.Add(-bought),
		}
		if delivered != nil {
			t.Delivered = true
			if *delivered >= 0 {
				t.DeliveredAt = now.Add(-*delivered)
			}
		}
		return t
	}
	at := func(d time.Duration) *time.Duration { return &d }
	legacy := at(-1) // entregue antes do campo existir: sem deliveredAt
	day := 24 * time.Hour
	if err := f.store.Append([]trades.Trade{
		lot("Luffy", "OP01-001", 10*day, at(47*time.Hour+59*time.Minute), 100, 110, "holding"),
		lot("Zoro", "OP01-025", 3*day, at(48*time.Hour+time.Minute), 200, 220, "holding"),
		lot("Nami", "OP01-016", 12*day, at(10*day), 50, 55, "sold"),
		lot("Nami", "OP01-016", 2*day, at(0), 50, 55, "holding"),
		lot("Robin", "OP01-017", 60*day, legacy, 40, 44, "sold"),
		lot("Robin", "OP01-017", 1*day, at(0), 40, 44, "holding"),
		lot("Usopp", "OP01-004", 0, nil, 30, 33, "holding"),
	}); err != nil {
		t.Fatal(err)
	}
	// O Teach chega agora pelo caminho do painel: delivered vira true.
	all, err := f.store.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, x := range all {
		if x.Name == "Teach" {
			if _, err := f.store.Update(x.ID, func(t *trades.Trade) { t.Delivered = true }); err != nil {
				t.Fatal(err)
			}
		}
	}
	if _, err := f.s.Checkout.Promos.Add(promos.Promo{Code: "COMUNIDADE5", Kind: promos.KindPercent, PercentBps: 500, NovidadesHoras: 48, Active: true}); err != nil {
		t.Fatal(err)
	}
	return f
}

type promoCheckReply struct {
	Code           string   `json:"code"`
	PercentBps     int64    `json:"percentBps"`
	NovidadesHoras int      `json:"novidadesHoras"`
	EligibleSKUs   []string `json:"eligibleSkus"`
	Error          string   `json:"error"`
	Message        string   `json:"message"`
	Reason         string   `json:"reason"`
}

func (f *checkoutFixture) promoCheck(t *testing.T, code string, skus ...string) (int, promoCheckReply) {
	t.Helper()
	lines := make([]map[string]any, 0, len(skus))
	for _, s := range skus {
		lines = append(lines, map[string]any{"sku": s, "qty": 1})
	}
	body := map[string]any{"code": code, "collectaUserId": "u1"}
	if skus != nil {
		body["lines"] = lines
	}
	rec := f.do(t, http.MethodPost, "/api/promos/check", body, storefrontHeaders())
	var out promoCheckReply
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("check: %d %s", rec.Code, rec.Body.String())
	}
	return rec.Code, out
}

func TestPromoCheckEligibleSKUs(t *testing.T) {
	f := novidadesServer(t, false)
	code, out := f.promoCheck(t, "comunidade5", teachSKU, luffySKU, zoroSKU, namiSKU, robinSKU, usoppSKU, "single|onepiece|nada|x||")
	if code != http.StatusOK || out.NovidadesHoras != 48 || out.PercentBps != 500 {
		t.Fatalf("check: %d %+v", code, out)
	}
	if !slices.Equal(out.EligibleSKUs, []string{teachSKU, luffySKU}) {
		t.Fatalf("eligible = %v (entregue agora e há 47h59 sim; 48h01, reposição, antigo sem data, não entregue e desconhecido não)", out.EligibleSKUs)
	}

	code, out = f.promoCheck(t, "COMUNIDADE5", zoroSKU, namiSKU, usoppSKU)
	if code != http.StatusConflict || out.Error != "coupon_invalid" || out.Reason != promoOnlyNew {
		t.Fatalf("sem novidade: %d %+v", code, out)
	}

	code, out = f.promoCheck(t, "COMUNIDADE5")
	if code != http.StatusOK || out.EligibleSKUs == nil || len(out.EligibleSKUs) != 0 {
		t.Fatalf("sem linhas: %d %+v", code, out)
	}

	// BEMVINDO: loja toda, como antes.
	code, out = f.promoCheck(t, "BEMVINDO", teachSKU, zoroSKU)
	if code != http.StatusOK || out.NovidadesHoras != 0 || !slices.Equal(out.EligibleSKUs, []string{teachSKU, zoroSKU}) {
		t.Fatalf("bemvindo: %d %+v", code, out)
	}
}

func TestPromoCheckKitFollowsBaseProduct(t *testing.T) {
	f := novidadesServer(t, false)
	f.s.Kits = kits.NewStore(filepath.Join(t.TempDir(), "kits.json"))
	for _, base := range []string{luffySKU, zoroSKU} {
		if _, err := f.s.Kits.Add(kits.Kit{BaseSKU: base, Units: 2, AskBRL: 190, Listed: true}); err != nil {
			t.Fatal(err)
		}
	}
	code, out := f.promoCheck(t, "COMUNIDADE5", kits.SKU(luffySKU, 2), kits.SKU(zoroSKU, 2))
	if code != http.StatusOK || !slices.Equal(out.EligibleSKUs, []string{kits.SKU(luffySKU, 2)}) {
		t.Fatalf("kit: %d %+v", code, out)
	}
}

func novidadesBody(promoSKUs []string, lines ...map[string]any) map[string]any {
	b := promoBody(1, 25000, "COMUNIDADE5")
	b["lines"] = lines
	if promoSKUs != nil {
		b["promoSkus"] = promoSKUs
	}
	return b
}

func line(sku string, qty int, unit, card int64) map[string]any {
	l := map[string]any{"sku": sku, "qty": qty, "unitCents": unit}
	if card > 0 {
		l["cardCents"] = card
	}
	return l
}

func TestPromoNovidadesOnlyNewPix(t *testing.T) {
	f := novidadesServer(t, false)
	o := f.createPromoOrder(t, novidadesBody([]string{teachSKU, luffySKU},
		line(teachSKU, 2, 25000, 0), line(luffySKU, 1, 10000, 0)))
	// 5% de R$ 600,00 = R$ 30,00; frete R$ 12,00.
	if o.Totals.ItemsBRL != 600 || o.Totals.DiscountBRL != 30 || o.Totals.TotalBRL != 582 {
		t.Fatalf("totals = %+v", o.Totals)
	}
	if o.Promo == nil || o.Promo.Code != "COMUNIDADE5" || !sameSKUSet(o.Promo.SKUs, []string{teachSKU, luffySKU}) {
		t.Fatalf("promo = %+v", o.Promo)
	}
	if itemsSumCents(f.gw.prefs[0].Items) != cents(o.Totals.TotalBRL) {
		t.Fatalf("itens no MP %d != total %d", itemsSumCents(f.gw.prefs[0].Items), cents(o.Totals.TotalBRL))
	}
}

func TestPromoNovidadesMixedPix(t *testing.T) {
	f := novidadesServer(t, false)
	o := f.createPromoOrder(t, novidadesBody([]string{luffySKU},
		line(luffySKU, 1, 10000, 0), line(zoroSKU, 1, 20000, 0)))
	// Só o Luffy (47h59) ganha: 5% de R$ 100,00. O Zoro (48h01) paga cheio.
	if o.Totals.ItemsBRL != 300 || o.Totals.DiscountBRL != 5 || o.Totals.TotalBRL != 307 {
		t.Fatalf("totals = %+v", o.Totals)
	}
	if !slices.Equal(o.Promo.SKUs, []string{luffySKU}) || o.Promo.ValueBRL != 5 {
		t.Fatalf("promo = %+v", o.Promo)
	}
}

func TestPromoNovidadesMixedCard(t *testing.T) {
	f := novidadesServer(t, true)
	b := novidadesBody([]string{teachSKU}, line(teachSKU, 1, 25000, 27500), line(zoroSKU, 1, 20000, 22000))
	b["paymentMethod"] = "card"
	b["deviceId"] = "armor.device"
	id := createCardOrder(t, f, b).ID
	o, err := f.s.Checkout.Orders.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	// No cartão, 5% sobre o preço do cartão do Teach (R$ 275,00) = R$ 13,75.
	if o.PaymentMethod != orders.PaymentCard || o.Totals.ItemsBRL != 495 || o.Totals.DiscountBRL != 13.75 || o.Totals.TotalBRL != 493.25 {
		t.Fatalf("card totals = %s %+v", o.PaymentMethod, o.Totals)
	}
}

func TestPromoNovidadesRefusals(t *testing.T) {
	f := novidadesServer(t, false)
	post := func(b map[string]any) (int, map[string]any) {
		rec := f.do(t, http.MethodPost, "/api/orders", b, storefrontHeaders())
		var out map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return rec.Code, out
	}

	// Sem novidade no carrinho: recusa e nenhum pedido.
	code, out := post(novidadesBody([]string{}, line(zoroSKU, 1, 20000, 0), line(namiSKU, 1, 5000, 0)))
	if code != http.StatusConflict || out["error"] != "coupon_invalid" || out["reason"] != promoOnlyNew {
		t.Fatalf("sem novidade: %d %v", code, out)
	}

	// O site mostrou o Zoro com desconto (aplicou com 47h59, pagou com 48h01).
	code, out = post(novidadesBody([]string{luffySKU, zoroSKU}, line(luffySKU, 1, 10000, 0), line(zoroSKU, 1, 20000, 0)))
	if code != http.StatusConflict || out["error"] != "promo_changed" {
		t.Fatalf("novidade vencida: %d %v", code, out)
	}
	if got, _ := json.Marshal(out["eligibleSkus"]); string(got) != `["`+luffySKU+`"]` {
		t.Fatalf("eligibleSkus = %s", got)
	}

	// Sem promoSkus, cupom de novidades não passa.
	code, out = post(novidadesBody(nil, line(luffySKU, 1, 10000, 0)))
	if code != http.StatusConflict || out["error"] != "promo_changed" {
		t.Fatalf("sem promoSkus: %d %v", code, out)
	}

	// Todas as novidades venceram: lista vazia, o site tira o cupom.
	code, out = post(novidadesBody([]string{zoroSKU}, line(zoroSKU, 1, 20000, 0)))
	if code != http.StatusConflict || out["error"] != "promo_changed" {
		t.Fatalf("todas vencidas: %d %v", code, out)
	}
	if got, _ := json.Marshal(out["eligibleSkus"]); string(got) != `[]` {
		t.Fatalf("eligibleSkus = %s", got)
	}

	if all, _ := f.s.Checkout.Orders.List(); len(all) != 0 {
		t.Fatalf("recusa não pode gravar pedido: %d", len(all))
	}
}

// A reposição de um produto antigo não é novidade: vale a primeira entrega do
// SKU, e o lote antigo vendido continua no arquivo.
func TestPromoNovidadesRestockIsNotNew(t *testing.T) {
	f := novidadesServer(t, false)
	first, err := f.s.skuFirstDelivered()
	if err != nil {
		t.Fatal(err)
	}
	if age := time.Since(first[namiSKU]); age < 239*time.Hour {
		t.Fatalf("primeira entrega da Nami = %s atrás, devia ser a do lote vendido", age)
	}
	if at, ok := first[robinSKU]; !ok || !at.IsZero() {
		t.Fatalf("Robin com lote antigo sem data devia contar como antigo: %v %v", at, ok)
	}
	if _, ok := first[usoppSKU]; ok {
		t.Fatal("Usopp não entregue não pode ter entrega")
	}
	for _, sku := range []string{namiSKU, robinSKU, usoppSKU} {
		if code, _ := f.promoCheck(t, "COMUNIDADE5", sku); code != http.StatusConflict {
			t.Fatalf("%s ganhou o cupom: %d", sku, code)
		}
	}
}

// Comprado e cadastrado há 10 dias, recebido agora: é novidade.
func TestPromoNovidadesOldPurchaseArrivingNow(t *testing.T) {
	f := novidadesServer(t, false)
	if code, _ := f.promoCheck(t, "COMUNIDADE5", usoppSKU); code != http.StatusConflict {
		t.Fatalf("Usopp antes de chegar: %d", code)
	}
	all, _ := f.store.List()
	for _, x := range all {
		if x.Name == "Usopp" {
			x.CreatedAt = time.Now().Add(-10 * 24 * time.Hour)
			if _, err := f.store.Update(x.ID, func(t *trades.Trade) { t.CreatedAt = x.CreatedAt; t.Delivered = true }); err != nil {
				t.Fatal(err)
			}
		}
	}
	code, out := f.promoCheck(t, "COMUNIDADE5", usoppSKU)
	if code != http.StatusOK || !slices.Equal(out.EligibleSKUs, []string{usoppSKU}) {
		t.Fatalf("Usopp recebido agora: %d %+v", code, out)
	}
}

// BEMVINDO segue igual: desconto em tudo, sem promoSkus e sem SKUs gravados.
func TestPromoWholeStoreUnchanged(t *testing.T) {
	f := novidadesServer(t, false)
	b := promoBody(1, 25000, "BEMVINDO")
	b["lines"] = []map[string]any{line(teachSKU, 1, 25000, 0), line(zoroSKU, 1, 20000, 0)}
	o := f.createPromoOrder(t, b)
	if o.Totals.DiscountBRL != 22.5 || o.Totals.TotalBRL != 439.5 || o.Promo.SKUs != nil {
		t.Fatalf("bemvindo = %+v %+v", o.Totals, o.Promo)
	}
	raw, _ := json.Marshal(o.Promo)
	if strings.Contains(string(raw), "skus") {
		t.Fatalf("pedido do BEMVINDO grava skus: %s", raw)
	}
}

// G578: desmarcar e marcar de novo pelo caminho do botão "Entregue" não faz
// um lote antigo, único do SKU, virar novidade.
func TestPromoNovidadesToggleDeliveredKeepsOld(t *testing.T) {
	f := novidadesServer(t, false)
	all, err := f.store.List()
	if err != nil {
		t.Fatal(err)
	}
	admin := map[string]string{"X-Admin-Token": "admin"}
	toggled := 0
	for _, x := range all {
		if x.Name != "Zoro" {
			continue
		}
		toggled++
		for _, on := range []bool{false, true} {
			rec := f.do(t, http.MethodPut, "/api/trades/"+x.ID+"?game=onepiece", map[string]any{"delivered": on}, admin)
			var got trades.Trade
			if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &got) != nil || got.Delivered != on {
				t.Fatalf("PUT delivered=%v: %d %s", on, rec.Code, rec.Body.String())
			}
			if !got.DeliveredAt.Equal(x.DeliveredAt) {
				t.Fatalf("PUT delivered=%v mudou a data: %s -> %s", on, x.DeliveredAt, got.DeliveredAt)
			}
		}
	}
	if toggled != 1 {
		t.Fatalf("lotes do Zoro: %d", toggled)
	}
	code, out := f.promoCheck(t, "COMUNIDADE5", zoroSKU)
	if code != http.StatusConflict || out.Error != "coupon_invalid" {
		t.Fatalf("zoro desmarcado e marcado de novo virou novidade: %d %+v", code, out)
	}
}

// Lote 178: caixa aberta antes da marca gera booster sem entrega, e o cupom o
// recusa. Marcar a compra inteira pela rota nova chega no booster, e o cupom
// passa a valer para ele. Os casos de data de antes não mudam.
func TestPromoNovidadesOpenedBoxThenPurchaseDelivered(t *testing.T) {
	f := novidadesServer(t, false)
	f.s.purchases = purchases.NewStore(filepath.Join(t.TempDir(), "purchases.json"), logx.New(io.Discard))
	order, err := f.s.purchases.Add(purchases.Purchase{Date: "2026-12-10", Store: "Loja Exemplo"})
	if err != nil {
		t.Fatal(err)
	}
	old := time.Now().Add(-5 * 24 * time.Hour)
	if err := f.store.Append([]trades.Trade{{
		ID: "caixa", Kind: "sealed", Name: "Caixa Exemplo", Number: "OP01-BOX", Qty: 1, BuyBRL: 240,
		Status: "holding", PurchaseID: order.ID, CreatedAt: old, UpdatedAt: old,
	}}); err != nil {
		t.Fatal(err)
	}
	booster, err := f.store.Open("caixa", 1, 24, trades.Trade{Kind: "sealed", Name: "Booster Exemplo", Number: "OP01-BST", AskBRL: 30, CardBRL: 33, Listed: true})
	if err != nil {
		t.Fatal(err)
	}
	sku := trades.SKU("onepiece", booster)
	if code, _ := f.promoCheck(t, "COMUNIDADE5", sku); code != http.StatusConflict {
		t.Fatalf("booster antes da marca: %d", code)
	}
	admin := map[string]string{"X-Admin-Token": "admin"}
	if rec := f.do(t, http.MethodPost, "/api/purchases/"+order.ID+"/delivered", nil, nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("sem senha: %d", rec.Code)
	}
	rec := f.do(t, http.MethodPost, "/api/purchases/"+order.ID+"/delivered", nil, admin)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"marked":1`) {
		t.Fatalf("marcar compra: %d %s", rec.Code, rec.Body.String())
	}
	if code, out := f.promoCheck(t, "COMUNIDADE5", sku); code != http.StatusOK || !slices.Equal(out.EligibleSKUs, []string{sku}) {
		t.Fatalf("booster depois da marca: %d %+v", code, out)
	}
	if code, _ := f.promoCheck(t, "COMUNIDADE5", zoroSKU); code != http.StatusConflict {
		t.Fatalf("zoro virou novidade: %d", code)
	}
	if code, _ := f.promoCheck(t, "COMUNIDADE5", luffySKU); code != http.StatusOK {
		t.Fatalf("luffy deixou de ser novidade: %d", code)
	}
}
