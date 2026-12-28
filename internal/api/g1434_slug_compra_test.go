package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/gaevents"
	"opdeals/internal/orders"
)

// G1434: a linha do pedido guarda o slug do produto na hora da compra, o mesmo da
// vitrine (item_id do view_item), e a página do pedido mostra.
func TestOrderLineKeepsStorefrontSlug(t *testing.T) {
	f := checkoutServer(t)
	var front storefrontResponse
	if err := json.Unmarshal(f.do(t, http.MethodGet, "/api/storefront", nil, nil).Body.Bytes(), &front); err != nil {
		t.Fatal(err)
	}
	o := f.createOrder(t)
	if len(o.Lines) != 1 {
		t.Fatalf("linhas = %+v", o.Lines)
	}
	want := ""
	for _, it := range front.Items {
		if it.SKU == o.Lines[0].SKU {
			want = it.Slug
		}
	}
	if want == "" {
		t.Fatalf("item %s fora da vitrine", o.Lines[0].SKU)
	}
	if o.Lines[0].Slug != want {
		t.Fatalf("slug gravado = %q, vitrine = %q", o.Lines[0].Slug, want)
	}

	var pub publicOrder
	if err := json.Unmarshal(f.do(t, http.MethodGet, "/api/orders/"+o.ID, nil, nil).Body.Bytes(), &pub); err != nil {
		t.Fatal(err)
	}
	if len(pub.Lines) != 1 || pub.Lines[0].Slug != want {
		t.Fatalf("linha pública = %+v, quero slug %q", pub.Lines, want)
	}
}

// Pedido de antes, sem slug: a linha pública segue sem o campo.
func TestOldOrderPublicLineHasNoSlug(t *testing.T) {
	f := checkoutServer(t)
	o, err := f.s.Checkout.Orders.Create(func(_ map[string]int, _ []orders.Order) (orders.Order, error) {
		return orders.Order{Buyer: orders.Buyer{Name: "Ana Souza", Email: "ana@example.com"},
			Lines: []orders.Line{{Name: "Booster Box", Kind: "sealed", Qty: 1, UnitBRL: 330}}}, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	body := f.do(t, http.MethodGet, "/api/orders/"+o.ID, nil, nil).Body.String()
	if strings.Contains(body, `"slug"`) {
		t.Fatalf("pedido sem slug mostrou o campo: %s", body)
	}
}

func g1434Paid(lines []orders.Line, coupons []orders.Coupon, promo *orders.Promo, now time.Time) orders.Order {
	return orders.Order{ID: "p1", Status: orders.StatusPaid, PaidAt: now.Add(-time.Hour), Lines: lines, Coupons: coupons, Promo: promo,
		Ads:    &orders.AdsContext{GAClientID: "111.222"},
		Totals: orders.Totals{ItemsBRL: 330, TotalBRL: 330}}
}

func g1434Purchase(t *testing.T, o orders.Order, now time.Time) (gaevents.Params, string) {
	t.Helper()
	hits, _ := gaHits([]orders.Order{o}, now)
	for _, h := range hits {
		if h.Key != "ga-purchase-"+o.ID {
			continue
		}
		for _, e := range h.Body.Events {
			if e.Name == gaevents.Purchase {
				raw, err := h.Payload()
				if err != nil {
					t.Fatal(err)
				}
				return e.Params, string(raw)
			}
		}
	}
	t.Fatalf("sem compra: %+v", hits)
	return gaevents.Params{}, ""
}

// A compra do servidor usa o slug como item_id. Linha de pedido antigo, sem slug,
// segue com o nome, como antes.
func TestGAPurchaseItemIDIsSlug(t *testing.T) {
	now := time.Now()
	o := g1434Paid([]orders.Line{
		{Name: "Teach", Slug: "onepiece-teach-op16-080", Qty: 1, UnitBRL: 250},
		{Name: "Booster Box", Kind: "sealed", Qty: 1, UnitBRL: 80},
	}, nil, nil, now)
	p, _ := g1434Purchase(t, o, now)
	if len(p.Items) != 2 || p.Items[0].ItemID != "onepiece-teach-op16-080" || p.Items[0].ItemName != "Teach" ||
		p.Items[1].ItemID != "Booster Box" || p.Items[1].ItemName != "Booster Box" {
		t.Fatalf("itens = %+v", p.Items)
	}
}

// G1445: a compra leva só o código promocional. O de indicação (IND-…) é de uma
// pessoa e nunca vai para o GA. Sem promocional, o campo não vai.
func TestGAPurchaseCoupon(t *testing.T) {
	now := time.Now()
	line := []orders.Line{{Name: "Teach", Qty: 1, UnitBRL: 330}}
	cases := []struct {
		name    string
		coupons []orders.Coupon
		promo   *orders.Promo
		want    string
	}{
		{"indicação e promocional", []orders.Coupon{{ID: "c1", Code: "IND-C1"}, {ID: "c2", Code: "IND-C2"}}, &orders.Promo{Code: "NATAL10"}, "NATAL10"},
		{"só promocional", nil, &orders.Promo{Code: "NATAL10"}, "NATAL10"},
		{"só indicação", []orders.Coupon{{ID: "c1", Code: "IND-C1"}}, nil, ""},
		{"sem cupom", nil, nil, ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			p, raw := g1434Purchase(t, g1434Paid(line, c.coupons, c.promo, now), now)
			if p.Coupon != c.want {
				t.Fatalf("coupon = %q, quero %q", p.Coupon, c.want)
			}
			if strings.Contains(raw, "IND-") {
				t.Fatalf("indicação foi para o GA: %s", raw)
			}
			if c.want == "" && strings.Contains(raw, `"coupon"`) {
				t.Fatalf("pedido sem cupom mandou o campo: %s", raw)
			}
			if c.want != "" && !strings.Contains(raw, `"coupon":"`+c.want+`"`) {
				t.Fatalf("envio sem o cupom: %s", raw)
			}
		})
	}
}

// G1445: no pedido público, só o código promocional vem com promo: true. É a marca que o
// site usa para mandar o cupom ao GA.
func TestPublicCouponMarksPromo(t *testing.T) {
	o := orders.Order{ID: "p1", Status: orders.StatusPaid,
		Coupons: []orders.Coupon{{ID: "c1", Code: "IND-C1", ValueBRL: 10}},
		Promo:   &orders.Promo{Code: "NATAL10", ValueBRL: 33}}
	raw, err := json.Marshal(publicView(o, time.Now(), nil).Coupons)
	if err != nil {
		t.Fatal(err)
	}
	want := `[{"code":"IND-C1","valueBRL":10},{"code":"NATAL10","valueBRL":33,"promo":true}]`
	if string(raw) != want {
		t.Fatalf("cupons públicos = %s, quero %s", raw, want)
	}
}
