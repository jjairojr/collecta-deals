package api

import (
	"context"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"opdeals/internal/game"
	"opdeals/internal/logx"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/shipping"
	"opdeals/internal/trades"
)

// G900, parte 1: o preço muda entre a prévia e a trava.
//
// handleOrderCreate confere o preço duas vezes: na prévia (resolveLines antes do frete)
// e de novo dentro da trava que grava o pedido (CreateReplacing). A cotação do frete
// fica entre as duas, e é ali que o teste muda o preço, como o painel faria enquanto
// a transportadora responde.

// hookQuoter roda before uma vez, antes de cotar.
type hookQuoter struct {
	*fakeQuoter
	before func()
	ran    bool
}

func (q *hookQuoter) Quote(ctx context.Context, from, to string, products []shipping.Product) ([]shipping.Service, error) {
	if q.before != nil && !q.ran {
		q.ran = true
		q.before()
	}
	return q.fakeQuoter.Quote(ctx, from, to, products)
}

func changePriceDuringQuote(f *checkoutFixture, change func()) *hookQuoter {
	q := &hookQuoter{fakeQuoter: f.quoter, before: change}
	f.s.Checkout.Quoter = q
	return q
}

// setTeachPrices muda o Pix dos dois lotes da Teach (o mais barato vale, orders.UnitPrice).
func setTeachPrices(t *testing.T, f *checkoutFixture, newer, older float64) {
	t.Helper()
	if _, err := f.store.SetListings(map[string]trades.Listing{
		f.newer.ID: {AskBRL: newer, Listed: true},
		f.older.ID: {AskBRL: older, Listed: true},
	}); err != nil {
		t.Fatal(err)
	}
}

func TestPriceChangeBetweenPreviewAndLockRejects(t *testing.T) {
	for _, c := range []struct {
		name         string
		newer, older float64
		wantCents    string
		total        float64
	}{
		{"baixou", 240, 260, `"unitCents":24000`, 492},
		{"subiu", 270, 280, `"unitCents":27000`, 552},
	} {
		t.Run(c.name, func(t *testing.T) {
			f := checkoutServer(t)
			q := changePriceDuringQuote(f, func() { setTeachPrices(t, f, c.newer, c.older) })
			rec := f.do(t, http.MethodPost, "/api/orders", validOrderBody(2, 25000), storefrontHeaders())
			if !q.ran {
				t.Fatal("a prévia barrou antes do frete: o teste não chegou na trava")
			}
			if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), `"price_changed"`) ||
				!strings.Contains(rec.Body.String(), c.wantCents) {
				t.Fatalf("trava: %d %s", rec.Code, rec.Body.String())
			}
			// Nada gravado: sem pedido, sem reserva, sem pagamento, sem baixa.
			if all := mustList(t, f); len(all) != 0 {
				t.Fatalf("pedido gravado com o preço velho: %+v", all)
			}
			if len(f.gw.prefs) != 0 {
				t.Fatalf("pagamento aberto: %+v", f.gw.prefs)
			}
			if sold := f.soldTrades(t); len(sold) != 0 {
				t.Fatalf("baixa: %+v", sold)
			}
			// O site manda o preço novo e o pedido sai com ele.
			o := f.createWith(t, validOrderBody(2, int64(c.newer*100)))
			if o.Lines[0].UnitBRL != c.newer || o.Totals.TotalBRL != c.total {
				t.Fatalf("pedido com o preço novo = %+v %+v", o.Lines, o.Totals)
			}
			if p := f.gw.prefs[0]; p.Items[0].UnitBRL != c.newer {
				t.Fatalf("pagamento = %+v", p.Items)
			}
		})
	}
}

// O cartão também é conferido na trava quando o comprador escolheu cartão. No Pix, o
// cartão que mudou não barra (G466), e o pedido sai com o Pix.
func TestCardPriceChangeBetweenPreviewAndLock(t *testing.T) {
	// O lote de R$ 260 passa a R$ 270: o cartão mínimo vai de R$ 286 a R$ 297 (×1,10);
	// o Pix mínimo continua R$ 250.
	raise := func(t *testing.T, f *checkoutFixture) func() {
		return func() {
			card := 320.0
			if _, err := f.store.SetListings(map[string]trades.Listing{
				f.newer.ID: {AskBRL: 250, Listed: true, CardBRL: &card},
				f.older.ID: {AskBRL: 270, Listed: true},
			}); err != nil {
				t.Error(err)
			}
		}
	}
	t.Run("cartão", func(t *testing.T) {
		f := cardPricedServer(t)
		q := changePriceDuringQuote(f, raise(t, f))
		rec := f.do(t, http.MethodPost, "/api/orders", methodOrderBody("card", 25000, 28600), storefrontHeaders())
		if !q.ran {
			t.Fatal("a prévia barrou antes do frete")
		}
		if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), `"cardCents":29700`) {
			t.Fatalf("trava: %d %s", rec.Code, rec.Body.String())
		}
		if len(mustList(t, f)) != 0 || len(f.gw.prefs) != 0 {
			t.Fatal("pedido ou pagamento com o cartão velho")
		}
	})
	t.Run("pix", func(t *testing.T) {
		f := cardPricedServer(t)
		q := changePriceDuringQuote(f, raise(t, f))
		o := f.createWith(t, methodOrderBody("pix", 25000, 28600))
		if !q.ran {
			t.Fatal("o frete não foi cotado")
		}
		if o.PaymentMethod != orders.PaymentPix || o.Lines[0].UnitBRL != 250 || o.Totals.TotalBRL != 262 {
			t.Fatalf("pedido Pix = %+v %+v", o.Lines, o.Totals)
		}
	})
}

// A tentativa barrada na trava não troca o pedido aberto do mesmo comprador (G478):
// ele segue pendente e segurando o estoque.
func TestPriceChangeInLockKeepsOpenOrder(t *testing.T) {
	f := checkoutServer(t)
	first := f.createOrder(t)
	changePriceDuringQuote(f, func() { setTeachPrices(t, f, 240, 260) })
	rec := f.do(t, http.MethodPost, "/api/orders", validOrderBody(1, 25000), storefrontHeaders())
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), `"price_changed"`) {
		t.Fatalf("trava: %d %s", rec.Code, rec.Body.String())
	}
	all := mustList(t, f)
	if len(all) != 1 || all[0].ID != first.ID || all[0].Status != orders.StatusPending || !all[0].Reserves(all[0].CreatedAt) {
		t.Fatalf("pedido aberto = %+v", all)
	}
}

// Depois da trava, o pedido fica com o preço travado: o pagamento desse total baixa o
// estoque por esse preço, e um pagamento no preço novo não fecha a conta.
func TestPriceChangeAfterLockKeepsOrderPrice(t *testing.T) {
	t.Run("pago no total travado", func(t *testing.T) {
		f := checkoutServer(t)
		o := f.createOrder(t) // 2 × R$ 250 + R$ 12
		setTeachPrices(t, f, 300, 310)
		f.gw.payments[40] = mercadopago.Payment{ID: 40, Status: "approved", ExternalReference: o.ID, AmountBRL: 512, Method: "pix"}
		f.webhook(t, "40", testWebhookSecret)
		got, _ := f.s.Checkout.Orders.Get(o.ID)
		if got.Status != orders.StatusPaid || got.Lines[0].UnitBRL != 250 || got.Totals.TotalBRL != 512 {
			t.Fatalf("pedido = %s %+v %+v", got.Status, got.Lines, got.Totals)
		}
		sold := f.soldTrades(t)
		if len(sold) != 2 {
			t.Fatalf("baixa = %+v", sold)
		}
		for _, s := range sold {
			if s.SellPrice != 250 {
				t.Fatalf("baixa com o preço de agora: %+v", s)
			}
		}
	})
	t.Run("pago no preço novo", func(t *testing.T) {
		f := checkoutServer(t)
		o := f.createOrder(t)
		setTeachPrices(t, f, 300, 310)
		f.gw.payments[41] = mercadopago.Payment{ID: 41, Status: "approved", ExternalReference: o.ID, AmountBRL: 612, Method: "pix"}
		f.webhook(t, "41", testWebhookSecret)
		got, _ := f.s.Checkout.Orders.Get(o.ID)
		if got.Status != orders.StatusFailed || !strings.Contains(got.Notes, "valor pago 612.00 difere do total 512.00") {
			t.Fatalf("pedido = %s %q", got.Status, got.Notes)
		}
		if sold := f.soldTrades(t); len(sold) != 0 {
			t.Fatalf("baixa = %+v", sold)
		}
	})
}

// O Pix aberto não é reaproveitado depois que o preço muda: o mesmo carrinho com o preço
// novo abre pedido e Pix novos, e o velho é trocado.
func TestPixNotReusedAfterPriceChange(t *testing.T) {
	f, gw := pixServer(t, true)
	first := createCardOrder(t, f, pixOrderBody())
	setTeachPrices(t, f, 240, 260)
	body := pixOrderBody()
	body["lines"] = []map[string]interface{}{{"sku": teachSKU, "qty": 2, "unitCents": 24000}}
	again := createCardOrder(t, f, body)
	if again.ID == first.ID {
		t.Fatal("Pix com o preço velho reaproveitado")
	}
	o := f.order(t, again.ID)
	if o.Lines[0].UnitBRL != 240 || o.Totals.TotalBRL != 492 {
		t.Fatalf("pedido novo = %+v %+v", o.Lines, o.Totals)
	}
	if len(gw.inputs) != 2 || gw.inputs[1].AmountBRL != 492 {
		t.Fatalf("Pix = %+v", gw.inputs)
	}
	if old := f.order(t, first.ID); old.Status != orders.StatusCancelled {
		t.Fatalf("pedido velho = %s", old.Status)
	}
}

// G900, parte 2: baixa parcial de estoque no pagamento.
//
// O pedido tem uma carta de One Piece e uma de Pokémon, cada uma no estoque do seu jogo.
// settle planeja a baixa inteira antes de vender (planStock) e vende linha a linha
// (sellStock). Os testes fixam o que acontece quando uma linha falta no plano e quando
// a venda de uma linha falha depois de a outra já ter saído.

const pikaPriceBRL = 40.0

type g900Fixture struct {
	*checkoutFixture
	pokeDir   string
	pokeStore *trades.Store
	pika      trades.Trade
	pikaSKU   string
}

func g900Server(t *testing.T) *g900Fixture {
	t.Helper()
	f := checkoutServer(t)
	dir := filepath.Join(t.TempDir(), "pokemon")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	st := trades.NewStore(filepath.Join(dir, "trades.json"), logx.New(io.Discard))
	f.s.games["pokemon"] = &GameStack{Game: game.Game{ID: "pokemon", Name: "Pokémon"}, Trades: st}
	pika, err := st.Add(trades.Trade{Number: "025", Name: "Pikachu", Set: "SV", Qty: 1, BuyBRL: 10, BuyDate: "2026-09-01", Status: "holding"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.SetListings(map[string]trades.Listing{pika.ID: {AskBRL: pikaPriceBRL, Listed: true}}); err != nil {
		t.Fatal(err)
	}
	return &g900Fixture{checkoutFixture: f, pokeDir: dir, pokeStore: st, pika: pika, pikaSKU: trades.SKU("pokemon", pika)}
}

// twoLineOrder: 1 Teach (R$ 250) e 1 Pikachu (R$ 40), frete R$ 12, total R$ 302.
func (f *g900Fixture) twoLineOrder(t *testing.T) orders.Order {
	t.Helper()
	body := validOrderBody(1, 25000)
	body["lines"] = []map[string]interface{}{
		{"sku": teachSKU, "qty": 1, "unitCents": 25000},
		{"sku": f.pikaSKU, "qty": 1, "unitCents": int64(pikaPriceBRL * 100)},
	}
	o := f.createWith(t, body)
	if len(o.Lines) != 2 || o.Lines[0].Game != "onepiece" || o.Lines[1].Game != "pokemon" || o.Totals.TotalBRL != 302 {
		t.Fatalf("pedido = %+v %+v", o.Lines, o.Totals)
	}
	return o
}

func (f *g900Fixture) pay(t *testing.T, o orders.Order, id int64) orders.Order {
	t.Helper()
	f.gw.payments[id] = mercadopago.Payment{ID: id, Status: "approved", ExternalReference: o.ID, AmountBRL: 302, Method: "pix"}
	if rec := f.webhook(t, strconv.FormatInt(id, 10), testWebhookSecret); rec.Code != http.StatusOK {
		t.Fatalf("aviso: %d %s", rec.Code, rec.Body.String())
	}
	got, err := f.s.Checkout.Orders.Get(o.ID)
	if err != nil {
		t.Fatal(err)
	}
	return got
}

// g900SiteSales conta as vendas do site no estoque do jogo, por comprador.
func g900SiteSales(t *testing.T, st *trades.Store) []trades.Trade {
	t.Helper()
	all, err := st.List()
	if err != nil {
		t.Fatal(err)
	}
	out := make([]trades.Trade, 0)
	for _, tr := range all {
		if tr.Status == "sold" && trades.ChannelOf(tr) == trades.ChannelSite {
			out = append(out, tr)
		}
	}
	return out
}

// Uma linha sem estoque na hora do pago: o pedido fica oversold e nada sai do estoque,
// nem a linha que tinha. Vale com a linha que falta em qualquer posição.
func TestPaidWithOneLineGoneSellsNothing(t *testing.T) {
	for _, gone := range []string{"segunda", "primeira"} {
		t.Run(gone, func(t *testing.T) {
			f := g900Server(t)
			o := f.twoLineOrder(t)
			want := "sem estoque para Pikachu x1"
			if gone == "segunda" {
				if _, err := f.pokeStore.Sell(f.pika.ID, trades.Sale{Qty: 1, SellPrice: 45, SellCurrency: "BRL", Buyer: "balcão"}); err != nil {
					t.Fatal(err)
				}
			} else {
				if _, err := f.store.Sell(f.older.ID, trades.Sale{Qty: 1, SellPrice: 300, SellCurrency: "BRL", Buyer: "balcão"}); err != nil {
					t.Fatal(err)
				}
				if _, err := f.store.Sell(f.newer.ID, trades.Sale{Qty: 2, SellPrice: 600, SellCurrency: "BRL", Buyer: "balcão"}); err != nil {
					t.Fatal(err)
				}
				want = "sem estoque para Teach x1"
			}
			for i := 0; i < 2; i++ { // o aviso repetido também não vende nada
				got := f.pay(t, o, 50)
				if got.Status != orders.StatusOversold || !strings.Contains(got.Notes, want) || got.HoldsStock() || !got.PaidAt.IsZero() {
					t.Fatalf("aviso %d: pedido = %s %q %+v", i, got.Status, got.Notes, got.Lines)
				}
				if a, b := g900SiteSales(t, f.store), g900SiteSales(t, f.pokeStore); len(a)+len(b) != 0 {
					t.Fatalf("aviso %d: baixa parcial %+v %+v", i, a, b)
				}
			}
		})
	}
}

// A venda da segunda linha falha depois de a primeira já ter saído (order_stock.go:282,
// aqui com o estoque de Pokémon sem poder gravar). Hoje: o pedido fica oversold, a
// primeira linha fica vendida e anotada no pedido, a segunda não, e a nota diz qual
// venda falhou. O aviso repetido não vende de novo.
func failSecondSale(t *testing.T) (*g900Fixture, orders.Order) {
	t.Helper()
	if os.Geteuid() == 0 {
		t.Skip("como root a pasta sem escrita ainda grava")
	}
	f := g900Server(t)
	o := f.twoLineOrder(t)
	if err := os.Chmod(f.pokeDir, 0o500); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chmod(f.pokeDir, 0o755) })
	got := f.pay(t, o, 60)
	if err := os.Chmod(f.pokeDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if got.Status != orders.StatusOversold || !strings.Contains(got.Notes, "baixa falhou em "+f.pika.ID) || !got.PaidAt.IsZero() {
		t.Fatalf("pedido = %s %q", got.Status, got.Notes)
	}
	op := g900SiteSales(t, f.store)
	if len(op) != 1 || op[0].SellPrice != 250 || op[0].Buyer != "Ana Souza — Site #1" {
		t.Fatalf("baixa da primeira linha = %+v", op)
	}
	if len(got.Lines[0].TradeIDs) != 1 || got.Lines[0].TradeIDs[0] != op[0].ID || len(got.Lines[1].TradeIDs) != 0 {
		t.Fatalf("vendas no pedido = %+v", got.Lines)
	}
	if pk := g900SiteSales(t, f.pokeStore); len(pk) != 0 {
		t.Fatalf("Pikachu vendido = %+v", pk)
	}
	return f, got
}

func TestPaidWithFailedSecondSaleKeepsFirstRecorded(t *testing.T) {
	f, o := failSecondSale(t)
	again := f.pay(t, o, 60)
	if again.Status != orders.StatusOversold || len(again.Lines[0].TradeIDs) != 1 || len(again.Lines[1].TradeIDs) != 0 {
		t.Fatalf("aviso repetido = %s %+v", again.Status, again.Lines)
	}
	if op, pk := g900SiteSales(t, f.store), g900SiteSales(t, f.pokeStore); len(op) != 1 || len(pk) != 0 {
		t.Fatalf("aviso repetido vendeu: %+v %+v", op, pk)
	}
}

// Pelo painel, marcar pago vende só o que faltou: a primeira linha não sai duas vezes.
func TestPartialSaleCompletedInPanelSellsOnlyTheRest(t *testing.T) {
	f, o := failSecondSale(t)
	first := o.Lines[0].TradeIDs[0]
	admin := map[string]string{"X-Admin-Token": "admin"}
	rec := f.do(t, http.MethodPatch, "/api/orders/"+o.ID, map[string]string{"status": "paid"}, admin)
	if rec.Code != http.StatusOK {
		t.Fatalf("painel: %d %s", rec.Code, rec.Body.String())
	}
	got, _ := f.s.Checkout.Orders.Get(o.ID)
	if got.Status != orders.StatusPaid || len(got.Lines[0].TradeIDs) != 1 || got.Lines[0].TradeIDs[0] != first || len(got.Lines[1].TradeIDs) != 1 {
		t.Fatalf("pedido = %s %+v", got.Status, got.Lines)
	}
	op, pk := g900SiteSales(t, f.store), g900SiteSales(t, f.pokeStore)
	if len(op) != 1 || len(pk) != 1 || pk[0].SellPrice != pikaPriceBRL {
		t.Fatalf("baixa = %+v %+v", op, pk)
	}
}

// Pelo painel, devolver o pedido oversold devolve ao estoque a linha que já tinha saído.
func TestPartialSaleRefundedInPanelReturnsFirstLine(t *testing.T) {
	f, o := failSecondSale(t)
	admin := map[string]string{"X-Admin-Token": "admin"}
	rec := f.do(t, http.MethodPatch, "/api/orders/"+o.ID, map[string]string{"status": "refunded"}, admin)
	if rec.Code != http.StatusOK {
		t.Fatalf("painel: %d %s", rec.Code, rec.Body.String())
	}
	got, _ := f.s.Checkout.Orders.Get(o.ID)
	if got.Status != orders.StatusRefunded || got.HoldsStock() || len(got.Lines[0].ReturnedTradeIDs) != 1 {
		t.Fatalf("pedido = %s %+v", got.Status, got.Lines)
	}
	if op := g900SiteSales(t, f.store); len(op) != 0 {
		t.Fatalf("Teach ainda vendida: %+v", op)
	}
	all, _ := f.store.List()
	holding := 0
	for _, tr := range all {
		if tr.Status == "holding" {
			holding += tr.Qty
		}
	}
	if holding != 3 {
		t.Fatalf("Teach em estoque = %d, quer 3", holding)
	}
}
