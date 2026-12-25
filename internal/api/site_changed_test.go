package api

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"opdeals/internal/trades"
)

// G1024: a vitrine recebe siteChangedAt, o mais novo entre a gravação do lote e
// o fim de uma ação de preço já vencida, nunca uma data no futuro. Lotes
// inventados.

func TestSiteChangedAtRule(t *testing.T) {
	end := time.Date(2026, 12, 25, 0, 0, 0, 0, saoPaulo)
	old := time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)
	late := time.Date(2026, 12, 27, 10, 0, 0, 0, time.UTC)
	cases := []struct {
		name         string
		sku          string
		stamped, now time.Time
		want         time.Time
	}{
		{"sem nada, vazio", "outro", time.Time{}, late, time.Time{}},
		{"só a gravação", "outro", old, late, old},
		{"ação vencida ganha da gravação mais velha", "alvo", old, late, end},
		{"gravação mais nova ganha da ação vencida", "alvo", late, late.Add(time.Hour), late},
		{"ação vence na hora exata: conta", "alvo", old, end, end},
		{"ação rodando não conta", "alvo", old, end.Add(-time.Second), old},
		{"ação de outro produto não conta", "outro", old, late, old},
		{"gravação no futuro não vai", "outro", late, old, time.Time{}},
		{"gravação no futuro, ação vencida vai", "alvo", late.Add(48 * time.Hour), late, end},
	}
	oldActions := priceActions
	t.Cleanup(func() { priceActions = oldActions })
	priceActions = []priceAction{{SKU: "alvo", Pix: 25, Until: end}}
	for _, c := range cases {
		if got := siteChangedAt(c.sku, c.stamped, c.now); !got.Equal(c.want) {
			t.Errorf("%s: %s, esperava %s", c.name, got, c.want)
		}
	}
}

// O caso do 30 Anos: a ação termina à meia-noite de São Paulo e o preço volta
// sozinho, sem gravação. A vitrine passa a mandar essa meia-noite em RFC3339.
// G1103: a gravação usa o relógio de verdade, então o fim da ação conta a partir
// dela (meia-noite de São Paulo, 2 dias depois), e não de uma data fixa que o
// relógio passa.
func TestStorefrontSiteChangedAt(t *testing.T) {
	k := kitServer(t)
	single := trades.Trade{ID: "carta", Number: "OP99-001", Name: "Carta Teste", Set: "OP99", Qty: 1, AskBRL: 10,
		Listed: true, Status: "holding", CreatedAt: time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC)}
	if err := k.store.Append([]trades.Trade{single}); err != nil {
		t.Fatal(err)
	}
	all, err := k.store.List()
	if err != nil {
		t.Fatal(err)
	}
	var stamped time.Time
	for _, x := range all {
		if x.ID == k.newLot.ID || x.ID == k.oldLot.ID {
			if !stamped.IsZero() && !x.SiteChangedAt.Equal(stamped) {
				t.Fatalf("os dois lotes do booster deviam ter a mesma data")
			}
			stamped = x.SiteChangedAt
		}
	}
	if stamped.IsZero() {
		t.Fatal("o booster listado pelo painel devia ter siteChangedAt")
	}
	day := stamped.In(saoPaulo)
	end := time.Date(day.Year(), day.Month(), day.Day()+2, 0, 0, 0, 0, saoPaulo)
	field := func(now time.Time) map[string]string {
		setPriceAction(t, priceAction{SKU: packSKU, Pix: 25, Card: 27.5, Until: end}, &now)
		rec := k.do(t, http.MethodGet, "/api/storefront", nil, nil)
		var raw struct {
			Items []map[string]any `json:"items"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &raw); err != nil {
			t.Fatal(err)
		}
		out := map[string]string{}
		for _, it := range raw.Items {
			v, ok := it["siteChangedAt"]
			if !ok {
				out[it["sku"].(string)] = "ausente"
				continue
			}
			if _, err := time.Parse(time.RFC3339, v.(string)); err != nil {
				t.Fatalf("siteChangedAt fora de RFC3339: %v", v)
			}
			out[it["sku"].(string)] = v.(string)
		}
		return out
	}
	running := field(stamped.Add(time.Minute))
	if got, want := running[packSKU], stamped.UTC().Format(time.RFC3339); got != want {
		t.Errorf("ação rodando: %s, esperava a gravação %s", got, want)
	}
	if got := running[trades.SKU("onepiece", single)]; got != "ausente" {
		t.Errorf("lote sem data: mandou %s", got)
	}

	after := field(end.Add(time.Hour))
	if got, want := after[packSKU], end.UTC().Format(time.RFC3339); got != want {
		t.Errorf("ação vencida: %s, esperava %s", got, want)
	}
	if got := after[packSKU]; len(got) < 10 || got[10:] != "T03:00:00Z" {
		t.Errorf("ação vencida: %s não é a meia-noite de São Paulo", got)
	}

	before := field(stamped.Add(-time.Hour))
	if got := before[packSKU]; got != "ausente" {
		t.Errorf("data no futuro foi para a vitrine: %s", got)
	}
}
