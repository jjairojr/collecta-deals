package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/trades"
)

// Lote 151: venda no balcão de item que um pedido do site reserva.

func counterSell(t *testing.T, f *checkoutFixture, id string, qty int, confirm bool) *httptest.ResponseRecorder {
	t.Helper()
	body := map[string]interface{}{"qty": qty, "sellPrice": 400, "sellCurrency": "BRL", "buyer": "balcão", "channel": "balcao"}
	if confirm {
		body["sellReserved"] = true
	}
	return f.do(t, http.MethodPost, "/api/trades/"+id+"/sell", body, adminHeaders)
}

type counterSaleOut struct {
	trades.Trade
	SiteOrders []int `json:"siteOrders"`
}

func decodeCounterSale(t *testing.T, rec *httptest.ResponseRecorder) counterSaleOut {
	t.Helper()
	var out counterSaleOut
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func (f *checkoutFixture) holdingQty(t *testing.T, id string) int {
	t.Helper()
	all, err := f.store.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, tr := range all {
		if tr.ID == id && tr.Status == "holding" {
			return tr.Qty
		}
	}
	return 0
}

func TestCounterSaleWithoutReservationSells(t *testing.T) {
	f := checkoutServer(t)
	rec := counterSell(t, f, f.newer.ID, 2, false)
	if rec.Code != http.StatusOK {
		t.Fatalf("venda sem reserva: status %d body %s", rec.Code, rec.Body.String())
	}
	if out := decodeCounterSale(t, rec); out.Status != "sold" || len(out.SiteOrders) != 0 {
		t.Fatalf("venda = %+v", out)
	}
	if strings.Contains(rec.Body.String(), "siteOrders") {
		t.Fatalf("venda sem reserva não traz siteOrders: %s", rec.Body.String())
	}
}

// Sobra estoque além da reserva: a venda passa sem aviso e o pedido fica intacto.
func TestCounterSaleAroundReservationSells(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t) // 2 de 3 reservadas
	if rec := counterSell(t, f, f.older.ID, 1, false); rec.Code != http.StatusOK {
		t.Fatalf("venda da unidade livre: status %d body %s", rec.Code, rec.Body.String())
	}
	got, _ := f.s.Checkout.Orders.Get(o.ID)
	if !got.CounterSoldAt.IsZero() || got.Notes != o.Notes {
		t.Fatalf("pedido não devia ser marcado: %+v", got)
	}
}

func TestCounterSaleOfReservedItemAsksFirst(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	rec := counterSell(t, f, f.newer.ID, 2, false)
	if rec.Code != http.StatusConflict {
		t.Fatalf("venda de item reservado sem confirmar: status %d body %s", rec.Code, rec.Body.String())
	}
	var body struct {
		Error   string `json:"error"`
		Motivo  string `json:"motivo"`
		Pedidos []int  `json:"pedidos"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Motivo != counterReservedReason || len(body.Pedidos) != 1 || body.Pedidos[0] != o.Number {
		t.Fatalf("409 = %+v", body)
	}
	if body.Error != "Reservado no site para o pedido #1." {
		t.Fatalf("texto do 409 = %q", body.Error)
	}
	if n := f.holdingQty(t, f.newer.ID); n != 2 {
		t.Fatalf("nada pode ser vendido sem confirmar: %d em estoque", n)
	}
	got, _ := f.s.Checkout.Orders.Get(o.ID)
	if !got.CounterSoldAt.IsZero() {
		t.Fatalf("pedido marcado sem venda: %+v", got)
	}
}

func TestCounterSaleConfirmedMarksTheOrder(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	rec := counterSell(t, f, f.newer.ID, 2, true)
	if rec.Code != http.StatusOK {
		t.Fatalf("venda confirmada: status %d body %s", rec.Code, rec.Body.String())
	}
	out := decodeCounterSale(t, rec)
	if out.Status != "sold" || len(out.SiteOrders) != 1 || out.SiteOrders[0] != o.Number {
		t.Fatalf("venda = %+v", out)
	}
	got, _ := f.s.Checkout.Orders.Get(o.ID)
	if got.Status != orders.StatusPending || got.CounterSoldAt.IsZero() || !strings.Contains(got.Notes, orders.CounterSoldNote) {
		t.Fatalf("pedido = %s marca %v notas %q", got.Status, got.CounterSoldAt, got.Notes)
	}
	// O pagamento que chega depois cai em Problemas, como antes do lote.
	f.gw.payments[9] = mercadopago.Payment{ID: 9, Status: "approved", ExternalReference: o.ID, AmountBRL: got.Totals.TotalBRL}
	f.webhook(t, "9", testWebhookSecret)
	paid, _ := f.s.Checkout.Orders.Get(o.ID)
	if paid.Status != orders.StatusOversold || !strings.Contains(paid.Notes, orders.CounterSoldNote) {
		t.Fatalf("pedido pago = %s notas %q", paid.Status, paid.Notes)
	}
}

// Vender a caixa fechada leva as boxes que um pedido do site precisa abrir dela.
func TestCounterSaleOfCaseHoldingReservedBoxes(t *testing.T) {
	p := packServer(t, 1)
	o := p.placeOrder(t, kitOrderBody(0, orderLine(linkBoxSKU, 3, 70000))) // 1 box solta + 2 de uma caixa
	if rec := counterSell(t, p.checkoutFixture, p.cases.ID, 1, false); rec.Code != http.StatusOK {
		t.Fatalf("a outra caixa está livre: status %d body %s", rec.Code, rec.Body.String())
	}
	all, _ := p.store.List()
	var left trades.Trade
	for _, tr := range all {
		if tr.Status == "holding" && trades.SKU("onepiece", tr) == linkCaseSKU {
			left = tr
		}
	}
	rec := counterSell(t, p.checkoutFixture, left.ID, 1, false)
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), `"pedidos":[`+itoaTest(o.Number)+`]`) {
		t.Fatalf("última caixa com boxes reservadas: status %d body %s", rec.Code, rec.Body.String())
	}
}

// Ajuste (a) do CEO: desfazer a venda com o pedido ainda reservando o item tira a
// marca e a nota fixa, e o pedido volta à recuperação.
func TestCounterSaleUndoWhileReservingClearsMark(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	if _, err := f.s.Checkout.Orders.Transact(o.ID, func(cur *orders.Order) error {
		cur.Notes = "nota da loja"
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	sold := decodeCounterSale(t, counterSell(t, f, f.newer.ID, 2, true))
	if len(sold.SiteOrders) != 1 {
		t.Fatalf("venda = %+v", sold)
	}
	if rec := f.do(t, http.MethodPost, "/api/trades/"+sold.ID+"/unsell", nil, adminHeaders); rec.Code != http.StatusOK {
		t.Fatalf("desfazer: status %d body %s", rec.Code, rec.Body.String())
	}
	got, _ := f.s.Checkout.Orders.Get(o.ID)
	if !got.CounterSoldAt.IsZero() || got.Notes != "nota da loja" || got.Status != orders.StatusPending {
		t.Fatalf("pedido depois de desfazer = %s marca %v notas %q", got.Status, got.CounterSoldAt, got.Notes)
	}
	// A recuperação só olha a marca: sem ela, o pedido volta a ser candidato.
	got.PaymentMethod = orders.PaymentPix
	got.MP.InitPoint = "https://exemplo.invalido/pix"
	now := got.CreatedAt.Add(reminderMinAge)
	got.ExpiresAt = now.Add(reminderMinLeft + time.Hour)
	if !reminderDue(got, now) {
		t.Fatalf("pedido sem marca devia voltar ao lembrete: %+v", got)
	}
}

// Desfazer a venda depois que o pedido já não reserva o item (pago e em
// Problemas) mantém a marca e a nota.
func TestCounterSaleUndoAfterOrderLeftKeepsMark(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	sold := decodeCounterSale(t, counterSell(t, f, f.newer.ID, 2, true))
	marked, _ := f.s.Checkout.Orders.Get(o.ID)
	f.gw.payments[9] = mercadopago.Payment{ID: 9, Status: "approved", ExternalReference: o.ID, AmountBRL: marked.Totals.TotalBRL}
	f.webhook(t, "9", testWebhookSecret)
	if rec := f.do(t, http.MethodPost, "/api/trades/"+sold.ID+"/unsell", nil, adminHeaders); rec.Code != http.StatusOK {
		t.Fatalf("desfazer: status %d body %s", rec.Code, rec.Body.String())
	}
	got, _ := f.s.Checkout.Orders.Get(o.ID)
	if got.Status != orders.StatusOversold || !got.CounterSoldAt.Equal(marked.CounterSoldAt) || !strings.Contains(got.Notes, orders.CounterSoldNote) {
		t.Fatalf("pedido pago depois de desfazer = %s marca %v notas %q", got.Status, got.CounterSoldAt, got.Notes)
	}
}
