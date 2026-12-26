package api

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"opdeals/internal/trades"
)

// G1195: o esgotado leva para o site a mudança mais nova entre os lotes vendidos
// do mesmo SKU, e o lote vendido antes do G1024 (sem SiteChangedAt) conta o dia
// da venda. Lotes inventados.

func soldLot(id, name string, created time.Time, sellDate string, stamped time.Time) trades.Trade {
	t := trades.Trade{ID: id, Kind: "sealed", Name: name, Set: "SEALED", Qty: 1, AskBRL: 110,
		Listed: true, Status: "sold", SellDate: sellDate, CreatedAt: created, UpdatedAt: created}
	t.SiteChangedAt = stamped
	return t
}

func soldOutDates(t *testing.T, f *checkoutFixture) map[string]string {
	t.Helper()
	rec := f.do(t, http.MethodGet, "/api/storefront", nil, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("vitrine: %d %s", rec.Code, rec.Body.String())
	}
	var raw struct {
		SoldOut []map[string]any `json:"soldOut"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &raw); err != nil {
		t.Fatal(err)
	}
	out := map[string]string{}
	for _, it := range raw.SoldOut {
		sku := it["sku"].(string)
		if _, dup := out[sku]; dup {
			t.Fatalf("esgotado repetido: %s", sku)
		}
		v, ok := it["siteChangedAt"].(string)
		if !ok {
			v = "ausente"
		}
		out[sku] = v
	}
	return out
}

func TestSoldOutTakesNewestSiteChange(t *testing.T) {
	f := checkoutServer(t)
	day := func(d int) time.Time { return time.Date(2026, 11, d, 15, 0, 0, 0, time.UTC) }

	// O caso do ST-37: lotes do mesmo cadastro (mesma hora), todos vendidos antes
	// do G1024, a última venda num lote que não é o primeiro.
	st := "(ING) Deck Teste - ST-99"
	created := day(1)
	// Lote vendido depois do G1024: o mais novo cadastrado vem primeiro na lista,
	// mas a venda mais nova foi no lote mais velho.
	op := "(ING) Booster Teste OP-99"
	// Lote sem data de venda nem gravação: segue sem data, como antes.
	bare := "(ING) Caixa Teste Sem Data"
	// Venda com data no futuro: não vai.
	ahead := "(ING) Caixa Teste Futura"
	lots := []trades.Trade{
		soldLot("st-a", st, created, "2026-11-10", time.Time{}),
		soldLot("st-b", st, created, "2026-11-20", time.Time{}),
		soldLot("st-c", st, created, "2026-11-15", time.Time{}),
		soldLot("op-velho", op, day(2), "2026-11-25", day(25)),
		soldLot("op-novo", op, day(5), "2026-11-08", day(8)),
		soldLot("sem-data", bare, day(3), "", time.Time{}),
		soldLot("futura", ahead, day(3), time.Now().AddDate(0, 0, 3).In(saoPaulo).Format("2006-01-02"), time.Time{}),
	}
	if err := f.store.Append(lots); err != nil {
		t.Fatal(err)
	}
	got := soldOutDates(t, f)
	want := map[string]string{
		trades.SKU("onepiece", lots[0]): "2026-11-20T03:00:00Z",
		trades.SKU("onepiece", lots[3]): day(25).Format(time.RFC3339),
		trades.SKU("onepiece", lots[5]): "ausente",
		trades.SKU("onepiece", lots[6]): "ausente",
	}
	for sku, w := range want {
		g, ok := got[sku]
		if !ok {
			t.Errorf("%s não veio nos esgotados", sku)
			continue
		}
		if g != w {
			t.Errorf("%s: siteChangedAt %s, esperava %s", sku, g, w)
		}
	}
}

// Um SKU que ainda tem lote à venda não vira esgotado, nem com venda mais nova.
func TestSoldOutSkipsSKUStillInStock(t *testing.T) {
	f := checkoutServer(t)
	at := time.Date(2026, 11, 1, 15, 0, 0, 0, time.UTC)
	name := "(ING) Deck Teste Ainda Tem"
	sold := soldLot("vendido", name, at, "2026-11-20", time.Time{})
	left := soldLot("sobrou", name, at.Add(-time.Hour), "", time.Time{})
	left.Status = "holding"
	if err := f.store.Append([]trades.Trade{sold, left}); err != nil {
		t.Fatal(err)
	}
	if g, ok := soldOutDates(t, f)[trades.SKU("onepiece", sold)]; ok {
		t.Errorf("SKU à venda apareceu nos esgotados (%s)", g)
	}
}

func TestNewerSiteChange(t *testing.T) {
	a, b := "2026-11-20T03:00:00Z", "2026-11-25T15:00:00Z"
	cases := []struct{ x, y, want string }{
		{a, b, b},
		{b, a, b},
		{"", b, b},
		{a, "", a},
		{"quebrado", a, a},
		{a, "quebrado", a},
		{"", "", ""},
		// Mesma hora em fusos diferentes: compara como hora, não como texto.
		{"2026-11-20T10:00:00-03:00", "2026-11-20T12:00:00Z", "2026-11-20T10:00:00-03:00"},
	}
	for _, c := range cases {
		if got := newerSiteChange(c.x, c.y); got != c.want {
			t.Errorf("newerSiteChange(%q, %q) = %q, esperava %q", c.x, c.y, got, c.want)
		}
	}
}
