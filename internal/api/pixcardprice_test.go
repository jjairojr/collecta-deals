package api

import (
	"net/http"
	"strings"
	"testing"

	"opdeals/internal/orders"
)

// No fixture o produto custa R$ 250 no Pix e R$ 286 no cartão. O site manda o
// cartão que mostrou em cardCents mesmo quando o comprador escolhe Pix (G466).

func TestPixOrderIgnoresChangedCardPrice(t *testing.T) {
	f := cardPricedServer(t)
	o := f.createWith(t, methodOrderBody("pix", 25000, 27000))
	if o.PaymentMethod != orders.PaymentPix || o.Lines[0].UnitBRL != 250 || o.Totals.TotalBRL != 262 {
		t.Fatalf("pix order with stale card price = %+v lines %+v", o.Totals, o.Lines)
	}
	if pref := f.gw.prefs[0]; pref.Method != "pix" || pref.Installments != 1 || pref.Items[0].UnitBRL != 250 {
		t.Fatalf("pref = %+v", pref)
	}
}

func TestPixOrderRejectsChangedPixPrice(t *testing.T) {
	f := cardPricedServer(t)
	rec := f.do(t, http.MethodPost, "/api/orders", methodOrderBody("pix", 24000, 28600), storefrontHeaders())
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), `"price_changed"`) ||
		!strings.Contains(rec.Body.String(), `"unitCents":25000`) {
		t.Fatalf("pix price diff: %d %s", rec.Code, rec.Body.String())
	}
	if len(f.gw.prefs) != 0 {
		t.Fatalf("no payment should start: %+v", f.gw.prefs)
	}
}

func TestCardOrderRejectsChangedCardPrice(t *testing.T) {
	f := cardPricedServer(t)
	rec := f.do(t, http.MethodPost, "/api/orders", methodOrderBody("card", 25000, 27000), storefrontHeaders())
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), `"price_changed"`) ||
		!strings.Contains(rec.Body.String(), `"cardCents":28600`) {
		t.Fatalf("card price diff: %d %s", rec.Code, rec.Body.String())
	}
	if len(f.gw.prefs) != 0 {
		t.Fatalf("no payment should start: %+v", f.gw.prefs)
	}
}

// Sem método escolhido, o cartão enviado continua conferido, como antes.
func TestOrderWithoutMethodStillChecksSentCardPrice(t *testing.T) {
	f := cardPricedServer(t)
	rec := f.do(t, http.MethodPost, "/api/orders", methodOrderBody("", 25000, 27000), storefrontHeaders())
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), `"cardCents":28600`) {
		t.Fatalf("no-method card price diff: %d %s", rec.Code, rec.Body.String())
	}
}

// A cotação de frete e a prévia usam a mesma conferência: só o cartão escolhido
// ou a falta de método conferem o cartão enviado.
func TestResolveLinesChecksCardByMethod(t *testing.T) {
	f := cardPricedServer(t)
	in := []orderLineInput{{SKU: teachSKU, Qty: 1, UnitCents: 25000, CardCents: 27000}}
	idx, err := f.s.buildSKUIndex()
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		method orders.PaymentMethod
		diffs  int
	}{{orders.PaymentPix, 0}, {orders.PaymentCard, 1}, {orders.PaymentAny, 1}} {
		res, err := resolveLines(in, idx, map[string]int{}, c.method)
		if err != nil {
			t.Fatal(err)
		}
		if len(res.priceDiffs) != c.diffs {
			t.Fatalf("method %q: diffs %+v, want %d", c.method, res.priceDiffs, c.diffs)
		}
	}
}
