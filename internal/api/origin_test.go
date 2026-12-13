package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"opdeals/internal/gaevents"
	"opdeals/internal/orders"
)

func TestOrderKeepsVisitOrigin(t *testing.T) {
	f := checkoutServer(t)
	landed := time.Now().Add(-20 * time.Minute).UTC().Truncate(time.Second)
	body := validOrderBody(1, 25000)
	body["origin"] = map[string]string{
		"utmSource": "facebook", "utmMedium": "paid_social", "utmCampaign": "lote-a", "utmContent": "booster 30 anos",
		"utmTerm": "ana@example.com", "fbclid": "IwAR0abc_DEF-1.2", "gclid": "bad id;", "referrer": "L.Instagram.com",
		"landedAt": landed.Format(time.RFC3339),
	}
	rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("create: %d %s", rec.Code, rec.Body)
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
	want := orders.Origin{UTMSource: "facebook", UTMMedium: "paid_social", UTMCampaign: "lote-a", UTMContent: "booster 30 anos",
		FBCLID: "IwAR0abc_DEF-1.2", Referrer: "l.instagram.com", LandedAt: landed}
	if o.Origin == nil || *o.Origin != want {
		t.Fatalf("origem gravada = %+v, quero %+v (e-mail no utm e gclid inválido fora)", o.Origin, want)
	}

	// A página do pedido (pública) não mostra a origem.
	pub := f.do(t, http.MethodGet, "/api/orders/"+out.ID, nil, nil)
	if pub.Code != http.StatusOK || strings.Contains(pub.Body.String(), "lote-a") || strings.Contains(pub.Body.String(), "IwAR0abc") {
		t.Fatalf("página do pedido = %d com a origem: %s", pub.Code, pub.Body)
	}

	// Pedido sem cookie de origem (site antigo, navegador sem cookie) segue normal.
	rec = f.do(t, http.MethodPost, "/api/orders", validOrderBody(1, 25000), storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("pedido sem origem: %d %s", rec.Code, rec.Body)
	}
}

func TestOriginClean(t *testing.T) {
	now := time.Date(2026, 12, 13, 18, 0, 0, 0, time.UTC)
	cases := []struct {
		name string
		in   *orders.Origin
		want *orders.Origin
	}{
		{"sem cookie", nil, nil},
		{"tudo inválido", &orders.Origin{UTMSource: "a@b.com", Referrer: "http://x", FBCLID: "a b"}, nil},
		{"direto: só a hora", &orders.Origin{LandedAt: now.Add(-time.Hour)}, &orders.Origin{LandedAt: now.Add(-time.Hour)}},
		{"hora antiga demais sai", &orders.Origin{UTMSource: "ig", LandedAt: now.Add(-10 * 24 * time.Hour)}, &orders.Origin{UTMSource: "ig"}},
		{"hora no futuro sai", &orders.Origin{UTMSource: "ig", LandedAt: now.Add(time.Hour)}, &orders.Origin{UTMSource: "ig"}},
		{"controle e espaços", &orders.Origin{UTMCampaign: "  lote\n a\t"}, &orders.Origin{UTMCampaign: "lote a"}},
		{"utm comprido é cortado", &orders.Origin{UTMContent: strings.Repeat("é", 150)}, &orders.Origin{UTMContent: strings.Repeat("é", 100)}},
		{"clique comprido sai", &orders.Origin{GCLID: strings.Repeat("a", 201)}, nil},
	}
	for _, c := range cases {
		got := c.in.Clean(now)
		if (got == nil) != (c.want == nil) || (got != nil && *got != *c.want) {
			t.Errorf("%s: %+v, quero %+v", c.name, got, c.want)
		}
	}
}

func TestGAPurchaseCarriesVisitOrigin(t *testing.T) {
	f := checkoutServer(t)
	now := time.Now()
	session := strconv.FormatInt(now.Add(-time.Hour).Unix(), 10)
	ga := &orders.AdsContext{GAClientID: "111.222", GASessionID: session}
	ids := map[string]string{}
	mk := func(name string, origin *orders.Origin) {
		o, err := f.s.Checkout.Orders.Create(func(_ map[string]int, _ []orders.Order) (orders.Order, error) {
			return orders.Order{Ads: ga, Origin: origin,
				Totals: orders.Totals{ItemsBRL: 100, ShippingBRL: 37.44, TotalBRL: 137.44},
				Lines:  []orders.Line{{Name: "Kit", Kind: "sealed", Qty: 1, UnitBRL: 100}}}, nil
		})
		if err != nil {
			t.Fatal(err)
		}
		ids[name] = o.ID
		if _, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) {
			x.Status, x.PaidAt = orders.StatusRefunded, now.Add(-30*time.Minute)
		}); err != nil {
			t.Fatal(err)
		}
	}
	mk("utm", &orders.Origin{UTMSource: "facebook", UTMMedium: "paid_social", UTMCampaign: "lote-a", UTMContent: "v1", UTMTerm: "t", FBCLID: "IwAR"})
	mk("site", &orders.Origin{Referrer: "l.instagram.com", FBCLID: "IwAR"})
	mk("direto", &orders.Origin{LandedAt: now.Add(-time.Hour)})
	mk("sem", nil)

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/ga/events", nil)
	req.Header.Set("X-Admin-Token", "admin")
	f.s.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("/api/ga/events = %d", rec.Code)
	}
	raw := rec.Body.String()
	if strings.Contains(raw, "IwAR") {
		t.Fatal("fbclid foi ao GA")
	}
	var resp gaEventsResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	byKey := map[string]gaevents.Body{}
	for _, h := range resp.Hits {
		byKey[h.Key] = h.Body
	}
	want := map[string]*gaevents.Campaign{
		"utm":    {Source: "facebook", Medium: "paid_social", Campaign: "lote-a", Content: "v1", Term: "t"},
		"site":   {Source: "l.instagram.com", Medium: "referral"},
		"direto": nil,
		"sem":    nil,
	}
	for name, c := range want {
		body, ok := byKey["ga-purchase-"+ids[name]]
		if !ok {
			t.Fatalf("%s: sem compra", name)
		}
		evs := body.Events
		if c == nil {
			if len(evs) != 1 || evs[0].Name != gaevents.Purchase {
				t.Errorf("%s: eventos %+v, quero só a compra", name, evs)
			}
			continue
		}
		if len(evs) != 2 || evs[0].Name != gaevents.CampaignDetails || evs[0].Campaign == nil || *evs[0].Campaign != *c ||
			evs[1].Name != gaevents.Purchase || evs[1].Params.TransactionID != ids[name] || evs[1].Params.Value != 137.44 {
			t.Errorf("%s: eventos %+v, quero campaign_details %+v e depois a compra", name, evs, c)
		}
		// O reembolso não leva a origem.
		if r := byKey["ga-refund-"+ids[name]]; len(r.Events) != 1 || r.Events[0].Name != gaevents.Refund {
			t.Errorf("%s: reembolso %+v", name, r.Events)
		}
	}

	// O JSON enviado ao GA tem os nomes do Measurement Protocol, dentro de "params".
	h := byKey["ga-purchase-"+ids["utm"]]
	payload, err := (gaevents.Hit{Body: h}).Payload()
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(payload), `{"name":"campaign_details","params":{"source":"facebook","medium":"paid_social","campaign":"lote-a","term":"t","content":"v1"}}`) ||
		!strings.Contains(string(payload), `"name":"purchase","params":{"transaction_id":"`+ids["utm"]+`"`) {
		t.Fatalf("payload = %s", payload)
	}
}
