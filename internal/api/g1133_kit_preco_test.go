package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"path/filepath"
	"strings"
	"testing"

	"opdeals/internal/kits"
	"opdeals/internal/logx"
)

func (f *checkoutFixture) kitsOnSale(t *testing.T) map[string]storefrontKit {
	t.Helper()
	var resp storefrontResponse
	if err := json.Unmarshal(f.do(t, http.MethodGet, "/api/storefront", nil, nil).Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	out := make(map[string]storefrontKit, len(resp.Kits))
	for _, k := range resp.Kits {
		out[k.SKU] = k
	}
	return out
}

func kitOrder(sku string, unitCents, cardCents int64, method string) map[string]interface{} {
	body := validOrderBody(1, unitCents)
	body["lines"] = []map[string]interface{}{{"sku": sku, "qty": 1, "unitCents": unitCents, "cardCents": cardCents}}
	body["paymentMethod"] = method
	return body
}

// G1133: o kit com Pix menor que a metade do cartão sai do /api/storefront e não
// vira pedido, no Pix e no cartão, como a unidade (TestIncoherentPriceIsNotSold).
// O kit coerente da mesma carta segue à venda, e o aviso sai uma vez só.
func TestG1133IncoherentKitIsNotSold(t *testing.T) {
	f, bad, good, buf := g1133Server(t)

	for i := 0; i < 3; i++ {
		on := f.kitsOnSale(t)
		if _, ok := on[bad.SKU()]; ok {
			t.Fatalf("kit incoerente no site: %+v", on)
		}
		if k, ok := on[good.SKU()]; !ok || k.AskBRL != 700 || k.CardBRL != 770 {
			t.Fatalf("kit coerente sumiu ou mudou: %+v", on)
		}
	}

	for _, method := range []string{"pix", "card", ""} {
		rec := f.do(t, http.MethodPost, "/api/orders", kitOrder(bad.SKU(), 10000, 600000, method), storefrontHeaders())
		if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "out_of_stock") {
			t.Fatalf("%q: status %d body %s", method, rec.Code, rec.Body.String())
		}
	}
	if all, _ := f.s.Checkout.Orders.List(); len(all) != 0 {
		t.Fatalf("kit incoerente virou pedido: %+v", all)
	}

	if n := strings.Count(buf.String(), "PRECO fora da venda: "+bad.SKU()+" (Pix R$ 100.00, cartão R$ 6000.00)"); n != 1 {
		t.Fatalf("aviso do kit saiu %d vezes:\n%s", n, buf.String())
	}
	if strings.Contains(buf.String(), good.SKU()) {
		t.Fatalf("kit coerente no aviso:\n%s", buf.String())
	}

	kept, err := f.s.Kits.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, k := range kept {
		if !k.Listed || (k.SKU() == bad.SKU() && (k.AskBRL != 100 || k.CardBRL != 6000)) {
			t.Fatalf("o cadastro do kit mudou: %+v", k)
		}
	}

	// O kit coerente vira pedido no Pix e no cartão (um servidor novo por vez,
	// porque o pedido reserva as 3 unidades).
	for _, method := range []string{"pix", "card"} {
		f, _, good, _ := g1133Server(t)
		rec := f.do(t, http.MethodPost, "/api/orders", kitOrder(good.SKU(), 70000, 77000, method), storefrontHeaders())
		if rec.Code != http.StatusOK {
			t.Fatalf("kit coerente %q: status %d body %s", method, rec.Code, rec.Body.String())
		}
		if all, _ := f.s.Checkout.Orders.List(); len(all) != 1 {
			t.Fatalf("kit coerente %q: %d pedidos", method, len(all))
		}
	}
}

// Teach OP16-080 com 3 unidades a R$ 250/260, um kit x2 incoerente (Pix R$ 100,
// cartão R$ 6.000) e um kit x3 coerente (Pix R$ 700, cartão R$ 770).
func g1133Server(t *testing.T) (*checkoutFixture, kits.Kit, kits.Kit, *bytes.Buffer) {
	t.Helper()
	f := checkoutServer(t)
	f.s.Kits = kits.NewStore(filepath.Join(t.TempDir(), "kits.json"))
	buf := &bytes.Buffer{}
	f.s.Checkout.Log = logx.New(buf)
	bad := kits.Kit{BaseSKU: teachSKU, Units: 2, AskBRL: 100, CardBRL: 6000, Listed: true}
	addKit(t, f.s, bad)
	good := kits.Kit{BaseSKU: teachSKU, Units: 3, AskBRL: 700, CardBRL: 770, Listed: true}
	addKit(t, f.s, good)
	return f, bad, good, buf
}

// A vitrine monta os kits a partir do que recebe: um kit incoerente que chegue
// até ela também fica de fora.
func TestG1133StorefrontKitsSkipsIncoherent(t *testing.T) {
	in := []storefrontItem{{SKU: teachSKU, Qty: 3}}
	listed := []kits.Kit{
		{BaseSKU: teachSKU, Units: 2, AskBRL: 100, CardBRL: 6000, Listed: true},
		{BaseSKU: teachSKU, Units: 3, AskBRL: 700, CardBRL: 770, Listed: true},
	}
	got := storefrontKits(listed, in)
	if len(got) != 1 || got[0].SKU != listed[1].SKU() {
		t.Fatalf("kits = %+v", got)
	}
}
