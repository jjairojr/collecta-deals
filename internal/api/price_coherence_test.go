package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"opdeals/internal/logx"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/trades"
)

func (f *checkoutFixture) setPrices(t *testing.T, pix, card float64) {
	t.Helper()
	if _, err := f.store.SetListings(map[string]trades.Listing{
		f.newer.ID: {AskBRL: pix, Listed: true, CardBRL: &card},
		f.older.ID: {AskBRL: pix, Listed: true, CardBRL: &card},
	}); err != nil {
		t.Fatal(err)
	}
}

func (f *checkoutFixture) itemsOnSale(t *testing.T) int {
	t.Helper()
	var resp storefrontResponse
	if err := json.Unmarshal(f.do(t, http.MethodGet, "/api/storefront", nil, nil).Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	return len(resp.Items)
}

// A slab que ficou com o Pix da carta crua (429,99) e o cartão certo (3.565) sai
// do catálogo e não vira pedido, no Pix e no cartão; corrigido o preço, volta.
func TestIncoherentPriceIsNotSold(t *testing.T) {
	f := checkoutServer(t)
	f.setPrices(t, 429.99, 3565)
	if n := f.itemsOnSale(t); n != 0 {
		t.Fatalf("catálogo mostrou %d itens com preço incoerente", n)
	}
	for _, method := range []string{"pix", "card", ""} {
		body := validOrderBody(1, 42999)
		body["lines"] = []map[string]interface{}{{"sku": teachSKU, "qty": 1, "unitCents": 42999, "cardCents": 356500}}
		body["paymentMethod"] = method
		rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
		if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "out_of_stock") {
			t.Fatalf("%q: status %d body %s", method, rec.Code, rec.Body.String())
		}
	}
	if all, _ := f.s.Checkout.Orders.List(); len(all) != 0 {
		t.Fatalf("virou pedido: %+v", all)
	}
	kept, err := f.store.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, tr := range kept {
		if tr.Status != "holding" || !tr.Listed || tr.AskBRL != 429.99 || tr.CardBRL != 3565 {
			t.Fatalf("a regra mudou o cadastro: %+v", tr)
		}
	}

	f.setPrices(t, 3100, 3565)
	if n := f.itemsOnSale(t); n != 2 {
		t.Fatalf("preço corrigido e %d itens à venda, queria 2", n)
	}
}

// Só o lote com preço incoerente sai: o outro, do mesmo SKU, segue à venda.
func TestIncoherentLotLeavesTheOther(t *testing.T) {
	f := checkoutServer(t)
	card := 3565.0
	if _, err := f.store.SetListings(map[string]trades.Listing{f.newer.ID: {AskBRL: 100, Listed: true, CardBRL: &card}}); err != nil {
		t.Fatal(err)
	}
	if n := f.itemsOnSale(t); n != 1 {
		t.Fatalf("itens = %d, queria 1", n)
	}
	idx, err := f.s.buildSKUIndex()
	if err != nil {
		t.Fatal(err)
	}
	if pix, _ := orders.UnitPrice(idx[teachSKU].trades); pix != 260 {
		t.Fatalf("preço = %v, queria o do lote certo (260)", pix)
	}
}

// Quem já comprou não é afetado: o pedido pendente é pago e baixado mesmo se o
// preço ficar incoerente depois.
func TestIncoherentPriceKeepsExistingOrder(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	f.setPrices(t, 100, 3565)
	f.gw.payments[77] = mercadopago.Payment{ID: 77, Status: "approved", ExternalReference: o.ID, AmountBRL: 512, Method: "pix"}
	if rec := f.webhook(t, "77", testWebhookSecret); rec.Code != http.StatusOK {
		t.Fatalf("webhook %d %s", rec.Code, rec.Body.String())
	}
	got, err := f.s.Checkout.Orders.Get(o.ID)
	if err != nil || got.Status != orders.StatusPaid {
		t.Fatalf("pedido = %s (%v), queria pago", got.Status, err)
	}
	units := 0
	for _, tr := range f.soldTrades(t) {
		units += tr.Qty
	}
	if units != 2 {
		t.Fatalf("baixou %d unidades, queria 2", units)
	}
}

// O item escondido é avisado no log uma vez por preço, com o SKU e sem repetir a
// cada visita ao site; um preço errado novo avisa de novo.
func TestIncoherentPriceIsLoggedOnce(t *testing.T) {
	f := checkoutServer(t)
	var buf bytes.Buffer
	f.s.Checkout.Log = logx.New(&buf)
	f.itemsOnSale(t)
	if n := strings.Count(buf.String(), "fora da venda"); n != 0 {
		t.Fatalf("avisou sem preço errado: %s", buf.String())
	}
	f.setPrices(t, 429.99, 3565)
	for i := 0; i < 3; i++ {
		f.itemsOnSale(t)
	}
	// Dois lotes do mesmo SKU, um aviso de cada.
	if n := strings.Count(buf.String(), teachSKU); n != 2 {
		t.Fatalf("avisos = %d, queria 2: %s", n, buf.String())
	}
	f.setPrices(t, 399.99, 3565)
	f.itemsOnSale(t)
	if n := strings.Count(buf.String(), teachSKU); n != 4 {
		t.Fatalf("preço errado novo não avisou: %s", buf.String())
	}
}
