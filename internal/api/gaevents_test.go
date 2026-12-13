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

func TestGAEventsSendPurchasesAndRefunds(t *testing.T) {
	f := checkoutServer(t)
	now := time.Now()
	session := strconv.FormatInt(now.Add(-3*time.Hour).Unix(), 10)
	ga := &orders.AdsContext{UserAgent: "Mozilla/5.0 teste", GAClientID: "111.222", GASessionID: session}
	ids := map[string]string{}
	mk := func(name string, status orders.Status, paid time.Time, ads *orders.AdsContext) {
		o, err := f.s.Checkout.Orders.Create(func(_ map[string]int, _ []orders.Order) (orders.Order, error) {
			return orders.Order{Ads: ads,
				Buyer:  orders.Buyer{Name: "Maria Souza", Email: "maria@x.com", Phone: "(62) 99339-9980"},
				Totals: orders.Totals{ItemsBRL: 330, ShippingBRL: 19.9, TotalBRL: 349.9},
				Lines:  []orders.Line{{Name: "Booster Box", Kind: "sealed", Meta: "JP", Qty: 1, UnitBRL: 330}}}, nil
		})
		if err != nil {
			t.Fatal(err)
		}
		ids[name] = o.ID
		if _, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) { x.Status, x.PaidAt = status, paid }); err != nil {
			t.Fatal(err)
		}
	}
	mk("pix-sem-voltar", orders.StatusPaid, now.Add(-2*time.Hour), ga)
	mk("reembolsado", orders.StatusRefunded, now.Add(-90*time.Minute), ga)
	mk("sem-cookie", orders.StatusShipped, now.Add(-time.Hour), &orders.AdsContext{UserAgent: "x"})
	mk("velho", orders.StatusDelivered, now.Add(-5*24*time.Hour), ga)
	mk("pendente", orders.StatusPending, time.Time{}, ga)
	mk("sessao-de-ontem", orders.StatusPaid, now.Add(-time.Hour),
		&orders.AdsContext{GAClientID: "333.444", GASessionID: strconv.FormatInt(now.Add(-30*time.Hour).Unix(), 10)})

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/ga/events", nil)
	f.s.Handler().ServeHTTP(rec, req)
	if rec.Code == http.StatusOK {
		t.Fatal("/api/ga/events sem token de admin respondeu 200")
	}
	rec = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "/api/ga/events", nil)
	req.Header.Set("X-Admin-Token", "admin")
	f.s.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("/api/ga/events = %d: %s", rec.Code, rec.Body.String())
	}
	var resp gaEventsResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	byKey := map[string]gaevents.Hit{}
	for _, h := range resp.Hits {
		byKey[h.Key] = h
	}
	want := []string{
		"ga-purchase-" + ids["pix-sem-voltar"],
		"ga-purchase-" + ids["reembolsado"], "ga-refund-" + ids["reembolsado"],
		"ga-purchase-" + ids["sessao-de-ontem"],
	}
	if len(resp.Hits) != len(want) {
		t.Fatalf("hits = %d, quero %d: %s", len(resp.Hits), len(want), rec.Body.String())
	}
	for _, k := range want {
		if _, ok := byKey[k]; !ok {
			t.Fatalf("faltou %s: %s", k, rec.Body.String())
		}
	}
	if resp.Skipped.SiteSemGA != 1 {
		t.Fatalf("site_sem_ga = %d, quero 1", resp.Skipped.SiteSemGA)
	}

	pix := byKey["ga-purchase-"+ids["pix-sem-voltar"]].Body
	ev := pix.Events[0]
	if pix.ClientID != "111.222" || ev.Name != "purchase" || ev.Params.TransactionID != ids["pix-sem-voltar"] ||
		ev.Params.Value != 349.9 || ev.Params.Shipping != 19.9 || ev.Params.Currency != "BRL" || ev.Params.SessionID != session {
		t.Fatalf("compra = %+v", pix)
	}
	if it := ev.Params.Items; len(it) != 1 || it[0].ItemID != "Booster Box" || it[0].Price != 330 || it[0].Quantity != 1 || it[0].ItemCategory2 != "sealed" {
		t.Fatalf("itens = %+v", it)
	}
	refund := byKey["ga-refund-"+ids["reembolsado"]].Body
	if refund.Events[0].Name != "refund" || refund.Events[0].Params.Value != 349.9 || refund.Events[0].Params.SessionID != "" {
		t.Fatalf("reembolso = %+v", refund)
	}
	if late := byKey["ga-purchase-"+ids["sessao-de-ontem"]].Body.Events[0].Params; late.SessionID != "" {
		t.Fatalf("sessão de mais de 24 horas foi junto: %+v", late)
	}

	// Nada de cliente sai no JSON.
	for _, bad := range []string{"Maria", "maria@x.com", "99339"} {
		if strings.Contains(rec.Body.String(), bad) {
			t.Fatalf("dado de cliente no envio ao GA: %q", bad)
		}
	}
}

func TestAdsContextKeepsOnlyValidGAIDs(t *testing.T) {
	cases := []struct {
		in              orders.AdsContext
		client, session string
	}{
		{orders.AdsContext{GAClientID: "111.222", GASessionID: "333"}, "111.222", "333"},
		{orders.AdsContext{GAClientID: "GA1.1.111.222", GASessionID: "333"}, "", ""},
		{orders.AdsContext{GAClientID: "", GASessionID: "333"}, "", ""},
		{orders.AdsContext{GAClientID: "111.222", GASessionID: "s333"}, "111.222", ""},
	}
	for _, c := range cases {
		out := c.in.Clean()
		got := [2]string{}
		if out != nil {
			got = [2]string{out.GAClientID, out.GASessionID}
		}
		if got != [2]string{c.client, c.session} {
			t.Fatalf("Clean(%+v) = %v, quero %s/%s", c.in, got, c.client, c.session)
		}
	}
}
