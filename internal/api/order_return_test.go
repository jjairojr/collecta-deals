package api

import (
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"opdeals/internal/game"
	"opdeals/internal/logx"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/syncqueue"
	"opdeals/internal/trades"
)

// returnFixture é um pedido de 2 caixas, 1 carta e 3 sleeves, com cupom de R$ 50.
type returnFixture struct {
	*checkoutFixture
	id string
}

func (f *checkoutFixture) lot(t *testing.T, st *trades.Store, tr trades.Trade) trades.Trade {
	t.Helper()
	tr.Status = "holding"
	got, err := st.Add(tr)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.SetListings(map[string]trades.Listing{got.ID: {AskBRL: 900, Listed: true}}); err != nil {
		t.Fatal(err)
	}
	return got
}

// sell cria o pedido já vendido, na situação pedida.
func (f *checkoutFixture) sell(t *testing.T, status orders.Status, discount float64, lines ...orders.Line) string {
	t.Helper()
	total := brl(itemsCents(lines)) - discount + 12
	o, err := f.s.Checkout.Orders.Create(func(map[string]int, []orders.Order) (orders.Order, error) {
		return orders.Order{
			Status: orders.StatusPending, Lines: lines, Buyer: orders.Buyer{Name: "Ana Souza"}, ExpiresAt: time.Now().Add(time.Hour),
			Totals: orders.Totals{ItemsBRL: brl(itemsCents(lines)), ShippingBRL: 12, DiscountBRL: discount, TotalBRL: total},
		}, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	f.gw.payments[900] = mercadopago.Payment{ID: 900, Status: "approved", ExternalReference: o.ID, AmountBRL: total, Method: "pix"}
	if rec := f.webhook(t, "900", testWebhookSecret); rec.Code != http.StatusOK {
		t.Fatalf("webhook: %d %s", rec.Code, rec.Body.String())
	}
	f.status(t, o.ID, orders.StatusPaid)
	if status != orders.StatusPaid {
		f.move(t, o.ID, status)
	}
	return o.ID
}

func (f *checkoutFixture) move(t *testing.T, id string, to orders.Status) {
	t.Helper()
	if rec := f.do(t, http.MethodPatch, "/api/orders/"+id, map[string]string{"status": string(to)}, adminHeaders); rec.Code != http.StatusOK {
		t.Fatalf("status %s: %d %s", to, rec.Code, rec.Body.String())
	}
	f.status(t, id, to)
}

func (f *checkoutFixture) status(t *testing.T, id string, want orders.Status) orders.Order {
	t.Helper()
	o, err := f.s.Checkout.Orders.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	if o.Status != want {
		t.Fatalf("status = %s, want %s (notas: %s)", o.Status, want, o.Notes)
	}
	return o
}

func returnServer(t *testing.T, status orders.Status) *returnFixture {
	t.Helper()
	f := checkoutServer(t)
	box := f.lot(t, f.store, trades.Trade{Kind: "sealed", Name: "Box", Set: "SEALED", Qty: 5, BuyBRL: 400.33, ShippingBRL: 10.01, BuyDate: "2026-10-01"})
	sleeve := f.lot(t, f.store, trades.Trade{Kind: "sealed", Name: "Sleeve", Set: "SEALED", Qty: 3, BuyBRL: 20, ShippingBRL: 1, BuyDate: "2026-10-01"})
	teach := orders.Line{SKU: teachSKU, Game: "onepiece", Name: "Teach", Qty: 1, UnitBRL: 250}
	return &returnFixture{checkoutFixture: f, id: f.sell(t, status, 50,
		orders.Line{SKU: trades.SKU("onepiece", box), Game: "onepiece", Kind: "sealed", Name: "Box", Qty: 2, UnitBRL: 600.1},
		teach,
		orders.Line{SKU: trades.SKU("onepiece", sleeve), Game: "onepiece", Kind: "sealed", Name: "Sleeve", Qty: 3, UnitBRL: 33.33},
	)}
}

func pick(line, units, out int) returnChoice { return returnChoice{Line: line, Units: units, Out: out} }

func (f *returnFixture) back(t *testing.T, picks ...returnChoice) *httptest.ResponseRecorder {
	t.Helper()
	return f.do(t, http.MethodPost, "/api/orders/"+f.id+"/return-stock", map[string]any{"lines": picks}, adminHeaders)
}

func (f *returnFixture) undo(t *testing.T, id string) *httptest.ResponseRecorder {
	t.Helper()
	return f.do(t, http.MethodPost, "/api/orders/"+f.id+"/undo-return", map[string]string{"id": id}, adminHeaders)
}

func wantCode(t *testing.T, rec *httptest.ResponseRecorder, code int, text string) {
	t.Helper()
	if rec.Code != code || !strings.Contains(rec.Body.String(), text) {
		t.Fatalf("resposta = %d %q, want %d com %q", rec.Code, strings.TrimSpace(rec.Body.String()), code, text)
	}
}

// out lê o pedido como o painel: o que está fora de cada linha.
func (f *returnFixture) out(t *testing.T) []int {
	t.Helper()
	rec := f.do(t, http.MethodGet, "/api/orders", nil, adminHeaders)
	var all []struct {
		ID    string `json:"id"`
		Lines []struct {
			UnitsOut *int `json:"unitsOut"`
		} `json:"lines"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &all); err != nil {
		t.Fatal(err)
	}
	var out []int
	for _, o := range all {
		if o.ID == f.id {
			for _, l := range o.Lines {
				out = append(out, *l.UnitsOut)
			}
		}
	}
	return out
}

func (f *returnFixture) wantOut(t *testing.T, want ...int) {
	t.Helper()
	if got := f.out(t); fmt.Sprint(got) != fmt.Sprint(want) {
		t.Fatalf("fora = %v, want %v", got, want)
	}
}

func (f *checkoutFixture) held(t *testing.T, name string) int {
	t.Helper()
	all, err := f.store.List()
	if err != nil {
		t.Fatal(err)
	}
	n := 0
	for _, tr := range all {
		if tr.Status == "holding" && tr.Name == name {
			n += tr.Qty
		}
	}
	return n
}

// money soma custo, frete e venda do estoque inteiro, em centavos.
func (f *checkoutFixture) money(t *testing.T) (cost, sales int64) {
	t.Helper()
	all, err := f.store.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, tr := range all {
		cost += int64(math.Round((tr.BuyBRL*float64(tr.Qty) + tr.ShippingBRL) * 100))
		if tr.Status == "sold" {
			sales += cents(tr.SellPrice)
		}
	}
	return cost, sales
}

func TestReturnOneItemKeepsTheRestSold(t *testing.T) {
	f := returnServer(t, orders.StatusDelivered)
	box, teach := f.held(t, "Box"), f.held(t, "Teach")
	cost, sales := f.money(t)
	wantCode(t, f.back(t, pick(1, 1, 1)), http.StatusOK, `"unitsOut":0`)
	f.wantOut(t, 2, 0, 3)
	if f.held(t, "Box") != box || f.held(t, "Teach") != teach+1 {
		t.Fatalf("estoque: box %d, teach %d", f.held(t, "Box"), f.held(t, "Teach"))
	}
	o := f.status(t, f.id, orders.StatusDelivered)
	if !o.StockReturnedAt.IsZero() {
		t.Fatal("devolução de parte marcou o estoque inteiro como devolvido")
	}
	r := o.Lines[1].Returns
	if len(r) != 1 || r[0].Units != 1 || !r[0].Shipped || !r[0].Live || r[0].At.IsZero() || o.Lines[1].Removed() != 1 {
		t.Fatalf("devoluções = %+v", r)
	}
	cost2, sales2 := f.money(t)
	if cost2 != cost || sales2 != sales-25000 {
		t.Fatalf("custo %d→%d, vendas %d→%d", cost, cost2, sales, sales2)
	}
}

func TestReturnBeforeShippingInTwoSteps(t *testing.T) {
	f := returnServer(t, orders.StatusPaid)
	wantCode(t, f.back(t, pick(2, 1, 3)), http.StatusOK, "")
	f.wantOut(t, 2, 1, 2)
	wantCode(t, f.back(t, pick(2, 1, 3)), http.StatusConflict, "Esse pedido mudou: 1 de 3 já voltou. Atualize a página.")
	wantCode(t, f.back(t, pick(2, 2, 2), pick(0, 1, 2)), http.StatusOK, "")
	f.wantOut(t, 1, 1, 0)
	wantCode(t, f.back(t, pick(2, 1, 2)), http.StatusConflict, "3 de 3 já voltaram")
	wantCode(t, f.back(t, pick(2, 1, 0)), http.StatusBadRequest, "inválida")
	f.move(t, f.id, orders.StatusShipped)
	f.wantOut(t, 1, 1, 0)
	o := f.status(t, f.id, orders.StatusShipped)
	if r := o.Lines[2].Returns; len(r) != 2 || r[0].Shipped || !r[0].Live {
		t.Fatalf("devoluções = %+v", r)
	}
	if f.held(t, "Sleeve") != 3 {
		t.Fatalf("sleeves = %d", f.held(t, "Sleeve"))
	}
}

func TestReturnRefusesTheWholeLiveOrder(t *testing.T) {
	for status, text := range map[orders.Status]string{
		orders.StatusPaid:      "Isso é o pedido inteiro. Mude o status para Reembolsado.\n",
		orders.StatusShipped:   "depois toque em Devolver ao estoque",
		orders.StatusDelivered: "depois toque em Devolver ao estoque",
	} {
		f := returnServer(t, status)
		held, lots := f.holdingUnits(t)
		wantCode(t, f.back(t, pick(0, 2, 2), pick(1, 1, 1), pick(2, 3, 3)), http.StatusConflict, text)
		wantCode(t, f.do(t, http.MethodPost, "/api/orders/"+f.id+"/return-stock", map[string]any{}, adminHeaders), http.StatusConflict, "nada a devolver")
		wantCode(t, f.do(t, http.MethodPost, "/api/orders/"+f.id+"/return-stock", nil, adminHeaders), http.StatusConflict, "nada a devolver")
		wantCode(t, f.back(t, pick(0, 1, 2), pick(0, 1, 2)), http.StatusBadRequest, "inválida")
		wantCode(t, f.back(t, pick(9, 1, 1)), http.StatusBadRequest, "inválida")
		wantCode(t, f.back(t, pick(0, -1, 2)), http.StatusBadRequest, "inválida")
		if h, l := f.holdingUnits(t); h != held || l != lots {
			t.Fatalf("uma recusa mexeu no estoque: %d/%d → %d/%d", held, lots, h, l)
		}
	}
	f := returnServer(t, orders.StatusPaid)
	wantCode(t, f.do(t, http.MethodPost, "/api/orders/"+f.id+"/return-stock", map[string]any{"lines": []returnChoice{pick(1, 1, 1)}}, nil), http.StatusUnauthorized, "")
}

func TestReturnTheRestAfterRefund(t *testing.T) {
	units := func(f *returnFixture) int { n, _ := f.holdingUnits(t); return n }

	before := returnServer(t, orders.StatusPaid)
	all := units(before) + 6
	wantCode(t, before.back(t, pick(0, 1, 2)), http.StatusOK, "")
	before.move(t, before.id, orders.StatusRefunded)
	before.wantOut(t, 0, 0, 0)
	if units(before) != all {
		t.Fatalf("antes do envio: %d unidades, want %d", units(before), all)
	}
	// De volta a pago, vende tudo menos o que saiu com o pedido valendo.
	before.move(t, before.id, orders.StatusPaid)
	before.wantOut(t, 1, 1, 3)
	if units(before) != all-5 {
		t.Fatalf("de volta a pago: %d unidades, want %d", units(before), all-5)
	}

	after := returnServer(t, orders.StatusDelivered)
	wantCode(t, after.back(t, pick(0, 1, 2)), http.StatusOK, "")
	after.move(t, after.id, orders.StatusRefunded)
	after.wantOut(t, 1, 1, 3)
	wantCode(t, after.back(t, pick(2, 2, 3)), http.StatusOK, "")
	if o := after.status(t, after.id, orders.StatusRefunded); !o.StockReturnedAt.IsZero() || o.Lines[2].Removed() != 0 {
		t.Fatalf("parte de um reembolsado: %+v", o.Lines[2])
	}
	// A escolha de tudo o que falta encerra, como o botão de hoje.
	wantCode(t, after.back(t, pick(0, 1, 1), pick(1, 1, 1), pick(2, 1, 1)), http.StatusOK, "")
	if o := after.status(t, after.id, orders.StatusRefunded); o.StockReturnedAt.IsZero() || o.HoldsStock() {
		t.Fatal("tudo voltou e o pedido não ficou marcado")
	}
	if units(after) != all {
		t.Fatalf("depois do envio: %d unidades, want %d", units(after), all)
	}
	after.move(t, after.id, orders.StatusPaid)
	after.wantOut(t, 1, 1, 3)
	if o := after.status(t, after.id, orders.StatusPaid); len(o.Lines[2].Returns) != 0 || len(o.Lines[0].Returns) != 1 {
		t.Fatalf("devoluções depois de vender de novo: %+v", o.Lines)
	}
}

func TestOldPanelStillReturnsEverything(t *testing.T) {
	f := returnServer(t, orders.StatusShipped)
	f.move(t, f.id, orders.StatusRefunded)
	f.wantOut(t, 2, 1, 3)
	wantCode(t, f.do(t, http.MethodPost, "/api/orders/"+f.id+"/return-stock", map[string]any{}, adminHeaders), http.StatusOK, "stockReturnedAt")
	f.wantOut(t, 0, 0, 0)
}

func TestUndoReturnSellsAsItWas(t *testing.T) {
	for _, status := range []orders.Status{orders.StatusPaid, orders.StatusShipped, orders.StatusDelivered} {
		f := returnServer(t, status)
		_, err := f.s.Checkout.Orders.Transact(f.id, func(*orders.Order) error { return nil })
		if err != nil {
			t.Fatal(err)
		}
		for _, tr := range f.soldTrades(t) {
			if _, err := f.store.Update(tr.ID, func(x *trades.Trade) { x.SellDate = "2026-11-20" }); err != nil {
				t.Fatal(err)
			}
		}
		cost, sales := f.money(t)
		wantCode(t, f.back(t, pick(0, 1, 2), pick(1, 1, 1)), http.StatusOK, "")
		o := f.status(t, f.id, status)
		for _, i := range []int{0, 1} {
			id := o.Lines[i].Returns[0].ID
			wantCode(t, f.undo(t, id), http.StatusOK, "")
			wantCode(t, f.undo(t, id), http.StatusConflict, "já foi desfeita")
		}
		f.wantOut(t, 2, 1, 3)
		o = f.status(t, f.id, status)
		if o.Lines[0].Removed() != 0 || o.Lines[1].Removed() != 0 {
			t.Fatalf("linhas = %+v", o.Lines)
		}
		cost2, sales2 := f.money(t)
		if cost2 != cost || sales2 != sales {
			t.Fatalf("%s: custo %d→%d, vendas %d→%d", status, cost, cost2, sales, sales2)
		}
		for _, tr := range f.soldTrades(t) {
			if tr.SellDate != "2026-11-20" || tr.Channel != trades.ChannelSite || tr.Buyer != "Ana Souza — Site #1" {
				t.Fatalf("venda refeita = %+v", tr)
			}
		}
	}
}

func TestUndoReturnRefusals(t *testing.T) {
	f := returnServer(t, orders.StatusPaid)
	wantCode(t, f.back(t, pick(2, 2, 3)), http.StatusOK, "")
	id := f.status(t, f.id, orders.StatusPaid).Lines[2].Returns[0].ID
	f.move(t, f.id, orders.StatusShipped)
	wantCode(t, f.undo(t, id), http.StatusConflict, "o pedido já foi enviado")
	f.move(t, f.id, orders.StatusPaid)

	var lot string
	all, _ := f.store.List()
	for _, tr := range all {
		if tr.Name == "Sleeve" && tr.Status == "holding" {
			lot = tr.ID
		}
	}
	if _, err := f.store.Sell(lot, trades.Sale{Qty: 1, SellPrice: 40, SellCurrency: "BRL", Channel: trades.ChannelBalcao}); err != nil {
		t.Fatal(err)
	}
	wantCode(t, f.undo(t, id), http.StatusConflict, "1 das 2 unidades já foi vendida a outro cliente. Nada mudou.")
	if f.held(t, "Sleeve") != 1 {
		t.Fatal("a recusa mexeu no estoque")
	}
	if _, err := f.store.Sell(lot, trades.Sale{SellPrice: 40, SellCurrency: "BRL", Channel: trades.ChannelBalcao}); err != nil {
		t.Fatal(err)
	}
	wantCode(t, f.undo(t, id), http.StatusConflict, "As 2 unidades já foram vendidas a outro cliente. Nada mudou.")
	f.wantOut(t, 2, 1, 1)

	wantCode(t, f.back(t, pick(0, 1, 2)), http.StatusOK, "")
	id = f.status(t, f.id, orders.StatusPaid).Lines[0].Returns[0].ID
	f.move(t, f.id, orders.StatusRefunded)
	wantCode(t, f.undo(t, id), http.StatusConflict, "só dá para desfazer com o pedido pago")
}

// Uma linha vendida de dois lotes volta da última venda para a primeira, cada unidade ao lote
// de onde saiu, e custa o mesmo que a devolução inteira de hoje.
func TestReturnFromTwoLots(t *testing.T) {
	sellThree := func() *returnFixture {
		f := checkoutServer(t)
		return &returnFixture{checkoutFixture: f, id: f.sell(t, orders.StatusShipped, 0,
			orders.Line{SKU: teachSKU, Game: "onepiece", Name: "Teach", Qty: 3, UnitBRL: 250.01})}
	}
	f := sellThree()
	for n, want := range []struct{ older, newer int }{{0, 1}, {0, 2}} {
		wantCode(t, f.back(t, pick(0, 1, 3-n)), http.StatusOK, "")
		costs := map[float64]int{}
		all, _ := f.store.List()
		for _, tr := range all {
			if tr.Status == "holding" {
				costs[tr.BuyBRL] += tr.Qty
			}
		}
		if costs[90] != want.older || costs[100] != want.newer {
			t.Fatalf("passo %d: lotes = %v", n, costs)
		}
	}
	wantCode(t, f.back(t, pick(0, 1, 1)), http.StatusConflict, "pedido inteiro")
	f.move(t, f.id, orders.StatusRefunded)
	wantCode(t, f.back(t, pick(0, 1, 1)), http.StatusOK, "")

	whole := sellThree()
	whole.move(t, whole.id, orders.StatusRefunded)
	wantCode(t, whole.do(t, http.MethodPost, "/api/orders/"+whole.id+"/return-stock", map[string]any{}, adminHeaders), http.StatusOK, "")
	cost, _ := f.money(t)
	cost2, _ := whole.money(t)
	if cost != cost2 {
		t.Fatalf("custo em partes %d, inteiro %d", cost, cost2)
	}
}

func TestReturnWhenTheLotIsGone(t *testing.T) {
	f := returnServer(t, orders.StatusDelivered)
	all, _ := f.store.List()
	for _, tr := range all {
		if tr.Status == "holding" {
			if err := f.store.Delete(tr.ID); err != nil {
				t.Fatal(err)
			}
		}
	}
	wantCode(t, f.back(t, pick(0, 1, 2)), http.StatusOK, "")
	f.wantOut(t, 1, 1, 3)
	if f.held(t, "Box") != 1 {
		t.Fatalf("boxes = %d", f.held(t, "Box"))
	}
	f.move(t, f.id, orders.StatusRefunded)
	wantCode(t, f.back(t, pick(0, 1, 1)), http.StatusOK, "")
	all, _ = f.store.List()
	lots := 0
	for _, tr := range all {
		if tr.Name == "Box" {
			lots++
		}
	}
	if f.held(t, "Box") != 2 || lots != 1 {
		t.Fatalf("a segunda unidade não juntou com a primeira: %d em %d lotes", f.held(t, "Box"), lots)
	}
}

func TestReturnPartOfAKitAndOfAnOldOrder(t *testing.T) {
	f := checkoutServer(t)
	loose := f.lot(t, f.store, trades.Trade{Kind: "sealed", Name: "Booster", Set: "SEALED", Qty: 10, BuyBRL: 10, BuyDate: "2026-10-01"})
	r := &returnFixture{checkoutFixture: f, id: f.sell(t, orders.StatusPaid, 0,
		orders.Line{SKU: "kit|x", StockSKU: trades.SKU("onepiece", loose), Units: 4, Game: "onepiece", Kind: "sealed", Name: "Kit", Qty: 1, UnitBRL: 75.9},
		orders.Line{SKU: teachSKU, Game: "onepiece", Name: "Teach", Qty: 1, UnitBRL: 250})}
	r.wantOut(t, 4, 1)
	_, sales := f.money(t)
	wantCode(t, r.back(t, pick(0, 1, 4)), http.StatusOK, "")
	r.wantOut(t, 3, 1)
	if _, now := f.money(t); sales-now != 1898 {
		t.Fatalf("saíram %d centavos da venda do kit, want 1898", sales-now)
	}

	// Antes de o pedido guardar as vendas dele, a linha não tem o que devolver.
	if _, err := f.s.Checkout.Orders.Update(r.id, func(o *orders.Order) { o.Lines[1].TradeIDs = nil }); err != nil {
		t.Fatal(err)
	}
	r.wantOut(t, 3, 0)
	wantCode(t, r.back(t, pick(1, 1, 1)), http.StatusConflict, "Esse pedido mudou")
	wantCode(t, r.back(t, pick(0, 3, 3)), http.StatusConflict, "pedido inteiro")
}

func TestReturnIgnoresASaleAlreadyUndone(t *testing.T) {
	f := returnServer(t, orders.StatusDelivered)
	o := f.status(t, f.id, orders.StatusDelivered)
	// O disco falhou entre o estoque e o pedido: a venda voltou e o pedido ainda a cita.
	if _, err := f.store.UnsellSiteSale(o.Lines[2].TradeIDs[0]); err != nil {
		t.Fatal(err)
	}
	held := f.held(t, "Sleeve")
	f.wantOut(t, 2, 1, 0)
	wantCode(t, f.back(t, pick(2, 1, 3)), http.StatusConflict, "Esse pedido mudou")
	if f.held(t, "Sleeve") != held {
		t.Fatal("voltou duas vezes")
	}
}

func TestReturnTellsWhatStoppedInTheMiddle(t *testing.T) {
	f := checkoutServer(t)
	dir := t.TempDir()
	other := trades.NewStore(filepath.Join(dir, "trades.json"), logx.New(io.Discard))
	f.s.games["pokemon"] = &GameStack{Game: game.Game{ID: "pokemon", Name: "Pokémon"}, Trades: other}
	mew := f.lot(t, other, trades.Trade{Name: "Mew", Number: "151", Set: "MEW", Qty: 4, BuyBRL: 10, BuyDate: "2026-10-01"})
	r := &returnFixture{checkoutFixture: f, id: f.sell(t, orders.StatusDelivered, 0,
		orders.Line{SKU: teachSKU, Game: "onepiece", Name: "Teach", Qty: 2, UnitBRL: 250},
		orders.Line{SKU: trades.SKU("pokemon", mew), Game: "pokemon", Name: "Mew", Qty: 2, UnitBRL: 30})}
	if err := os.Chmod(dir, 0o555); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chmod(dir, 0o755) })
	wantCode(t, r.back(t, pick(1, 1, 2)), http.StatusInternalServerError, "nada voltou ao estoque")
	r.wantOut(t, 2, 2)
	wantCode(t, r.back(t, pick(0, 1, 2), pick(1, 1, 2)), http.StatusConflict, "Só parte voltou: 1× Teach voltou; Mew não. Motivo:")
	r.wantOut(t, 1, 2)
	if o := r.status(t, r.id, orders.StatusDelivered); o.Lines[0].Removed() != 1 || o.Lines[1].Removed() != 0 {
		t.Fatalf("linhas = %+v", o.Lines)
	}
}

func TestReturnAdjustsTheLigaQueue(t *testing.T) {
	for _, removed := range []bool{false, true} {
		p := packServer(t, 4)
		f := &returnFixture{checkoutFixture: p.checkoutFixture, id: p.sell(t, orders.StatusShipped, 0,
			orders.Line{SKU: trades.SKU("onepiece", p.cases), Game: "onepiece", Kind: "sealed", Name: "Case OP18", Qty: 2, UnitBRL: 8000},
			orders.Line{SKU: linkBoxSKU, Game: "onepiece", Kind: "sealed", Name: "Box OP18", Qty: 3, UnitBRL: 700})}
		open := func() string {
			all, err := f.s.SyncQueue.List(syncqueue.StatusPending)
			if err != nil {
				t.Fatal(err)
			}
			sum := map[string]int{}
			for _, task := range all {
				sum[task.Action+" "+task.Name] += task.Qty
			}
			return fmt.Sprint(sum)
		}
		// 2 cases levam 24 boxes do anúncio do box.
		if got, want := open(), "map[remove Box OP18:27 remove Case OP18:2]"; got != want {
			t.Fatalf("fila da venda = %s", got)
		}
		if removed {
			all, _ := f.s.SyncQueue.List(syncqueue.StatusPending)
			for _, task := range all {
				if _, err := f.s.SyncQueue.SetStatus(task.ID, syncqueue.StatusDone, ""); err != nil {
					t.Fatal(err)
				}
			}
		}
		wantCode(t, f.back(t, pick(0, 1, 2), pick(1, 1, 3)), http.StatusOK, "")
		want := "map[remove Box OP18:14 remove Case OP18:1]"
		if removed {
			want = "map[restore Box OP18:13 restore Case OP18:1]"
		}
		if got := open(); got != want {
			t.Fatalf("já retirado %t: fila = %s, want %s", removed, got, want)
		}
		o := f.status(t, f.id, orders.StatusShipped)
		for _, l := range o.Lines {
			wantCode(t, f.undo(t, l.Returns[0].ID), http.StatusOK, "")
		}
		want = "map[remove Box OP18:27 remove Case OP18:2]"
		if removed {
			want = "map[]"
		}
		if got := open(); got != want {
			t.Fatalf("já retirado %t, desfeito: fila = %s, want %s", removed, got, want)
		}
	}
}

func TestAdminOrderShowsWhatEachLinePaid(t *testing.T) {
	f := returnServer(t, orders.StatusPaid)
	o := f.status(t, f.id, orders.StatusPaid)
	view := f.s.adminOrder(o)
	byLine := map[string]int64{}
	for _, item := range discountedItems(o.Lines, cents(o.Totals.DiscountBRL)) {
		byLine[item.ID] += int64(item.Qty) * cents(item.UnitBRL)
	}
	var sum int64
	for _, l := range view.Lines {
		if cents(l.PaidBRL) != byLine[l.SKU] {
			t.Fatalf("%s: %.2f, e ao Mercado Pago foram %d centavos", l.Name, l.PaidBRL, byLine[l.SKU])
		}
		sum += cents(l.PaidBRL)
	}
	if sum != cents(o.Totals.ItemsBRL-o.Totals.DiscountBRL) {
		t.Fatalf("soma das linhas = %d", sum)
	}
	// A página do cliente continua com o pedido como foi comprado, sem nada disto.
	wantCode(t, f.back(t, pick(0, 1, 2)), http.StatusOK, "")
	public, err := json.Marshal(publicView(f.status(t, f.id, orders.StatusPaid), time.Now(), nil))
	if err != nil {
		t.Fatal(err)
	}
	for _, secret := range []string{"returns", "unitsOut", "paidBRL", "lotID"} {
		if strings.Contains(string(public), secret) {
			t.Fatalf("a página pública mostra %s: %s", secret, public)
		}
	}
	if !strings.Contains(string(public), `"qty":2`) {
		t.Fatalf("a página pública mudou: %s", public)
	}
}

// Dois aparelhos, uma venda de balcão e o aviso de devolução do Mercado Pago ao mesmo tempo:
// nenhuma unidade aparece nem some.
func TestReturnsAtTheSameTime(t *testing.T) {
	for round := range 40 {
		f := returnServer(t, orders.StatusPaid)
		held, _ := f.holdingUnits(t)
		units := held + 6
		refund := round%2 == 0
		var ok sync.Map
		var wg sync.WaitGroup
		for n := range 6 {
			wg.Go(func() {
				if rec := f.back(t, pick(2, 2, 3)); rec.Code == http.StatusOK {
					ok.Store(n, true)
				}
			})
		}
		wg.Go(func() {
			_, _ = f.store.Sell(f.newer.ID, trades.Sale{Qty: 1, SellPrice: 200, SellCurrency: "BRL", Channel: trades.ChannelBalcao})
		})
		if refund {
			f.gw.payments[900] = mercadopago.Payment{ID: 900, Status: "refunded", ExternalReference: f.id}
			wg.Go(func() { f.webhook(t, "900", testWebhookSecret) })
		}
		wg.Wait()
		wins := 0
		ok.Range(func(any, any) bool { wins++; return true })
		if wins > 1 || (!refund && wins != 1) {
			t.Fatalf("rodada %d: %d devoluções entraram", round, wins)
		}
		now, _ := f.holdingUnits(t)
		for _, tr := range f.soldTrades(t) {
			now += tr.Qty
		}
		if now != units {
			t.Fatalf("rodada %d: %d unidades, eram %d", round, now, units)
		}
		if refund {
			f.wantOut(t, 0, 0, 0)
		} else {
			f.wantOut(t, 2, 1, 1)
			id := f.status(t, f.id, orders.StatusPaid).Lines[2].Returns[0].ID
			var undone sync.Map
			for n := range 4 {
				wg.Go(func() {
					if rec := f.undo(t, id); rec.Code == http.StatusOK {
						undone.Store(n, true)
					}
				})
			}
			wg.Wait()
			wins = 0
			undone.Range(func(any, any) bool { wins++; return true })
			f.wantOut(t, 2, 1, 3)
			if wins != 1 {
				t.Fatalf("rodada %d: desfez %d vezes", round, wins)
			}
		}
	}
}

// O lote de onde a peça saiu acabou, e o produto está mais caro em outro: ao voltar sozinha,
// ela põe o preço antigo no site. O painel avisa antes, e ninguém muda o preço.
func TestAdminOrderWarnsOfTheOldPrice(t *testing.T) {
	site := func(f *returnFixture) float64 {
		all, err := f.store.List()
		if err != nil {
			t.Fatal(err)
		}
		return f.s.sitePrices("onepiece", all)[teachSKU]
	}
	line := func(f *returnFixture) adminLine {
		return f.s.adminOrder(f.status(t, f.id, orders.StatusDelivered)).Lines[0]
	}
	f := checkoutServer(t)
	// As 3 Teach saem: dois lotes inteiros, a 260 e a 250.
	r := &returnFixture{checkoutFixture: f, id: f.sell(t, orders.StatusDelivered, 0,
		orders.Line{SKU: teachSKU, Game: "onepiece", Name: "Teach", Qty: 3, UnitBRL: 250},
		orders.Line{SKU: oneBox(t, f), Game: "onepiece", Kind: "sealed", Name: "Box", Qty: 1, UnitBRL: 10})}
	if l := line(r); l.Resale != nil || l.SiteBRL != 0 {
		t.Fatalf("sem o produto no site não há o que comparar: %+v", l)
	}
	again := f.lot(t, f.store, trades.Trade{Number: "OP16-080", Name: "Teach", Set: "OP16", Qty: 2, BuyBRL: 100, BuyDate: "2026-12-01"})
	list := func(ask float64) {
		if _, err := f.store.SetListings(map[string]trades.Listing{again.ID: {AskBRL: ask, Listed: true}}); err != nil {
			t.Fatal(err)
		}
	}
	list(240)
	if l := line(r); l.Resale != nil {
		t.Fatalf("volta mais cara que o site: nada muda lá, %+v", l.Resale)
	}
	list(330)
	l := line(r)
	if want := []resalePart{{2, 250}, {1, 260}}; fmt.Sprint(l.Resale) != fmt.Sprint(want) || l.SiteBRL != 330 {
		t.Fatalf("resale = %v a %v, want %v a 330", l.Resale, l.SiteBRL, want)
	}
	wantCode(t, r.back(t, pick(0, 1, 3)), http.StatusOK, "")
	if got := site(r); got != 250 {
		t.Fatalf("site = %v, e o aviso dizia 250", got)
	}
	// O que falta volta agora a um lote que já vende por esse preço.
	if l := line(r); l.Resale != nil {
		t.Fatalf("resale = %+v", l.Resale)
	}
}

func oneBox(t *testing.T, f *checkoutFixture) string {
	t.Helper()
	return trades.SKU("onepiece", f.lot(t, f.store, trades.Trade{Kind: "sealed", Name: "Box", Set: "SEALED", Qty: 1, BuyBRL: 5, BuyDate: "2026-10-01"}))
}
