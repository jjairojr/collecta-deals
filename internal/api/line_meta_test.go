package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/orders"
	"opdeals/internal/postsale"
	"opdeals/internal/trades"
)

// The only sealed products that keep the Liga code in the number field.
var sealedWithCode = map[string]string{
	"Caixa de Booster Vendetta":               "136720",
	"Caixa de Booster Escuridão Absoluta":     "136634",
	"Blister Quádruplo Binacle":               "136637",
	"Blister Triplo Slowpoke":                 "136638",
	"(CHN) Caixa de Booster - GEM Pack Vol.4": "135504",
}

func TestInternalCodeStaysOutOfTheOrder(t *testing.T) {
	for name, code := range sealedWithCode {
		t.Run(code, func(t *testing.T) {
			f := checkoutServer(t)
			box, err := f.store.Add(trades.Trade{Kind: "sealed", Number: code, Name: name, Condition: "SEALED", Qty: 2, BuyBRL: 100, BuyDate: "2026-09-01", Status: "holding"})
			if err != nil {
				t.Fatal(err)
			}
			if _, err := f.store.SetListings(map[string]trades.Listing{box.ID: {AskBRL: 250, Listed: true}}); err != nil {
				t.Fatal(err)
			}
			body := validOrderBody(1, 25000)
			body["lines"] = []map[string]any{{"sku": trades.SKU("onepiece", box), "qty": 1, "unitCents": 25000}}
			rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
			if rec.Code != http.StatusOK {
				t.Fatalf("create: %d %s", rec.Code, rec.Body.String())
			}
			var out struct {
				ID string `json:"id"`
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
				t.Fatal(err)
			}
			o, err := f.s.Checkout.Orders.Get(out.ID)
			if err != nil {
				t.Fatal(err)
			}
			if l := o.Lines[0]; l.Name != name || l.Meta != "" || l.SKU != trades.SKU("onepiece", box) {
				t.Fatalf("line = %+v", l)
			}
			if it := f.gw.prefs[0].Items[0]; it.Title != name || it.Description != "sealed · onepiece" {
				t.Fatalf("item = %+v", it)
			}
			c := postsale.Candidate{Item: postsale.Item{Name: name, Meta: o.Lines[0].Meta, UnitBRL: 250}}
			if got := postsale.FallbackPitch(c); strings.Contains(got, "()") || strings.Contains(got, code) {
				t.Fatalf("pitch = %q", got)
			}
		})
	}
}

func TestLineMetaKeepsTheCardNumber(t *testing.T) {
	for want, tr := range map[string]trades.Trade{
		"OP16 · OP16-080 · Parallel · NM": {Set: "OP16", Number: "OP16-080", Variant: "Parallel", Condition: "NM"},
		"151 · 199 · NM":                  {Kind: trades.KindSingle, Set: "151", Number: "199", Condition: "NM"},
		"Vendetta · Português":            {Kind: "sealed", Set: "Vendetta", Number: "136720", Variant: "Português", Condition: "SEALED"},
		"Azul":                            {Kind: trades.KindAccessory, Number: "90210", Variant: "Azul", Condition: "ACESSORIO"},
	} {
		if got := lineMeta(tr); got != want {
			t.Errorf("lineMeta(%+v) = %q, want %q", tr, got, want)
		}
	}
}

func TestPublicViewHidesTheCodeOfAnOldOrder(t *testing.T) {
	old := orders.Order{Lines: []orders.Line{
		{Kind: "sealed", Meta: "136720"},
		{Kind: trades.KindAccessory, Meta: "136637"},
		{Kind: "sealed", Meta: "151"},
		{Kind: "sealed", Meta: "Vendetta · Português"},
		{Kind: trades.KindSingle, Meta: "136720"},
		{Meta: "136720"},
	}}
	want := []string{"", "", "151", "Vendetta · Português", "136720", "136720"}
	for i, l := range publicView(old, time.Now(), nil).Lines {
		if l.Meta != want[i] {
			t.Errorf("line %d = %q, want %q", i, l.Meta, want[i])
		}
	}
}
