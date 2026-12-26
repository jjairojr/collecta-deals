package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
	"time"

	"opdeals/internal/trades"
)

// G1241: trocar de jogo e juntar lotes guardam o endereço antigo em
// formerSlugs. A vitrine só ganha o campo nos itens afetados. Dado inventado.

func mergeTrades(t *testing.T, s *Server, gameID string, ids ...string) trades.Trade {
	t.Helper()
	body, _ := json.Marshal(map[string][]string{"ids": ids})
	rec := queueCall(t, http.MethodPost, "/api/trades/merge?game="+gameID, "", string(body), s.handleTradesMerge)
	if rec.Code != http.StatusOK {
		t.Fatalf("merge status = %d: %s", rec.Code, rec.Body.String())
	}
	var out trades.Trade
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func TestMoveKeepsTheSlugOfTheOldGame(t *testing.T) {
	s, op, _ := twoGameServer(t)
	pkm := s.games["pokemon"].Trades
	item := createTrade(t, s, "onepiece", `{"name":"Teach Inventado","number":"OP16-080","qty":1,"buyBRL":10,"status":"holding"}`)
	fromOP := trades.Slug("onepiece", item)

	if res := moveTrade(t, s, item.ID, `{"from":"onepiece","to":"pokemon"}`); res.StatusCode != http.StatusOK {
		t.Fatalf("move status = %d", res.StatusCode)
	}
	got := ledgerTrades(t, pkm)[item.ID]
	if !slices.Equal(got.FormerSlugs, []string{fromOP}) || trades.Slug("pokemon", got) == fromOP {
		t.Fatalf("formerSlugs %v, want [%s]", got.FormerSlugs, fromOP)
	}

	// De volta: o slug de hoje sai da lista e entra o do Pokémon.
	if res := moveTrade(t, s, item.ID, `{"from":"pokemon","to":"onepiece"}`); res.StatusCode != http.StatusOK {
		t.Fatalf("move back status = %d", res.StatusCode)
	}
	back := ledgerTrades(t, op)[item.ID]
	if want := []string{trades.Slug("pokemon", item)}; !slices.Equal(back.FormerSlugs, want) {
		t.Fatalf("de volta, formerSlugs %v, want %v", back.FormerSlugs, want)
	}
}

func TestMergeKeepsTheSlugsOfTheLotsThatGo(t *testing.T) {
	s, _, acc := twoGameServer(t)
	pkm := s.games["pokemon"].Trades
	a := createTrade(t, s, "pokemon", `{"name":"Zekrom Inventado","number":"031/031","variant":"Foil","condition":"NM","qty":1,"buyBRL":10,"status":"holding"}`)
	b := createTrade(t, s, "pokemon", `{"name":"Zekrom Inventado Exclusivo","number":"031/031","variant":"Foil","condition":"NM","qty":1,"buyBRL":20,"status":"holding"}`)
	c := createTrade(t, s, "pokemon", `{"name":"Zekrom Inventado","number":"031/031","variant":"Foil","condition":"NM","qty":1,"buyBRL":30,"status":"holding"}`)

	got := mergeTrades(t, s, "pokemon", b.ID, a.ID)
	want := []string{trades.Slug("pokemon", b)}
	if got.ID != a.ID || !slices.Equal(ledgerTrades(t, pkm)[a.ID].FormerSlugs, want) {
		t.Fatalf("juntado %s, gravado %v, want %s com %v", got.ID, ledgerTrades(t, pkm)[a.ID].FormerSlugs, a.ID, want)
	}
	// Mesma carta, mesmo endereço: nada novo.
	again := mergeTrades(t, s, "pokemon", a.ID, c.ID)
	if !slices.Equal(again.FormerSlugs, want) {
		t.Fatalf("mesma carta mudou formerSlugs para %v", again.FormerSlugs)
	}

	// Acessórios saem no site sob o jogo "acessorios".
	x := createTrade(t, s, "onepiece", `{"kind":"accessory","name":"Sleeve Inventado","qty":1,"buyBRL":10,"status":"holding"}`)
	y := createTrade(t, s, "onepiece", `{"kind":"accessory","name":"Sleeve Inventado Azul","qty":1,"buyBRL":10,"status":"holding"}`)
	mergeTrades(t, s, "onepiece", x.ID, y.ID)
	if want := []string{trades.Slug(accessoryGameID, y)}; !slices.Equal(ledgerTrades(t, acc)[x.ID].FormerSlugs, want) {
		t.Fatalf("acessório: formerSlugs %v, want %v", ledgerTrades(t, acc)[x.ID].FormerSlugs, want)
	}
}

// rawStorefront devolve os itens da vitrine como o servidor escreve, por SKU e
// na ordem.
func rawStorefront(t *testing.T, s *Server) (map[string]json.RawMessage, []json.RawMessage) {
	t.Helper()
	rec := httptest.NewRecorder()
	s.handleStorefront(rec, httptest.NewRequest(http.MethodGet, "/api/storefront", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("storefront status = %d", rec.Code)
	}
	var resp struct {
		Items []json.RawMessage `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	bySKU := make(map[string]json.RawMessage, len(resp.Items))
	for _, raw := range resp.Items {
		var it struct {
			SKU string `json:"sku"`
		}
		if err := json.Unmarshal(raw, &it); err != nil {
			t.Fatal(err)
		}
		bySKU[it.SKU] = raw
	}
	return bySKU, resp.Items
}

func TestStorefrontGainsFormerSlugsOnlyOnAffectedItems(t *testing.T) {
	oldNow := priceActionNow
	t.Cleanup(func() { priceActionNow = oldNow })
	fixed := time.Date(2026, 12, 26, 12, 0, 0, 0, saoPaulo)
	priceActionNow = func() time.Time { return fixed }

	s, op, acc := twoGameServer(t)
	pkm := s.games["pokemon"].Trades
	keepP := createTrade(t, s, "pokemon", `{"name":"Pikachu Inventado","number":"025/165","qty":2,"buyBRL":5,"status":"holding"}`)
	keepO := createTrade(t, s, "onepiece", `{"name":"Luffy Inventado","number":"OP01-001","qty":1,"buyBRL":5,"status":"holding"}`)
	a := createTrade(t, s, "pokemon", `{"name":"Zekrom Inventado","number":"031/031","qty":1,"buyBRL":10,"status":"holding"}`)
	b := createTrade(t, s, "pokemon", `{"name":"Zekrom Inventado Exclusivo","number":"031/031","qty":1,"buyBRL":20,"status":"holding"}`)
	m := createTrade(t, s, "onepiece", `{"name":"Teach Inventado","number":"OP16-080","qty":1,"buyBRL":10,"status":"holding"}`)
	if _, err := pkm.SetListings(map[string]trades.Listing{keepP.ID: {AskBRL: 9.9, Listed: true}, a.ID: {AskBRL: 99, Listed: true}, b.ID: {AskBRL: 120, Listed: true}}); err != nil {
		t.Fatal(err)
	}
	if _, err := op.SetListings(map[string]trades.Listing{keepO.ID: {AskBRL: 19.9, Listed: true}}); err != nil {
		t.Fatal(err)
	}
	before, _ := rawStorefront(t, s)

	if res := moveTrade(t, s, m.ID, `{"from":"onepiece","to":"pokemon"}`); res.StatusCode != http.StatusOK {
		t.Fatalf("move status = %d", res.StatusCode)
	}
	if _, err := pkm.SetListings(map[string]trades.Listing{m.ID: {AskBRL: 15, Listed: true}}); err != nil {
		t.Fatal(err)
	}
	mergeTrades(t, s, "pokemon", a.ID, b.ID)
	after, order := rawStorefront(t, s)

	// 1. Quem não mudou sai igual, byte a byte.
	for _, sku := range []string{trades.SKU("pokemon", keepP), trades.SKU("onepiece", keepO)} {
		if !bytes.Equal(before[sku], after[sku]) {
			t.Fatalf("%s mudou:\nantes  %s\ndepois %s", sku, before[sku], after[sku])
		}
	}

	// 2. Os mesmos lotes sem formerSlugs (o que o servidor de antes gravaria)
	// dão a mesma vitrine, tirando só o campo dos 2 itens afetados.
	twin, _, _ := twoGameServer(t)
	for _, pair := range [][2]*trades.Store{{op, twin.games["onepiece"].Trades}, {pkm, twin.games["pokemon"].Trades}, {acc, twin.accessories}} {
		all, err := pair[0].List()
		if err != nil {
			t.Fatal(err)
		}
		for i := range all {
			all[i].FormerSlugs = nil
		}
		slices.Reverse(all) // List vem do mais novo; Append grava na ordem de criação.
		if err := pair[1].Append(all); err != nil {
			t.Fatal(err)
		}
	}
	_, control := rawStorefront(t, twin)
	if len(control) != len(order) {
		t.Fatalf("itens: %d, controle %d", len(order), len(control))
	}
	withField := map[string][]string{}
	for i, raw := range order {
		var it struct {
			SKU         string   `json:"sku"`
			FormerSlugs []string `json:"formerSlugs"`
		}
		if err := json.Unmarshal(raw, &it); err != nil {
			t.Fatal(err)
		}
		stripped := raw
		if it.FormerSlugs != nil {
			withField[it.SKU] = it.FormerSlugs
			field, _ := json.Marshal(it.FormerSlugs)
			stripped = bytes.Replace(raw, append([]byte(`,"formerSlugs":`), field...), nil, 1)
		}
		if !bytes.Equal(stripped, control[i]) {
			t.Fatalf("item %d fora o campo:\nnovo     %s\ncontrole %s", i, stripped, control[i])
		}
	}
	movedNow := ledgerTrades(t, pkm)[m.ID]
	want := map[string][]string{
		trades.SKU("pokemon", movedNow): {trades.Slug("onepiece", m)},
		trades.SKU("pokemon", a):        {trades.Slug("pokemon", b)},
	}
	if len(withField) != len(want) {
		t.Fatalf("itens com formerSlugs: %v, want %v", withField, want)
	}
	for sku, slugs := range want {
		if !slices.Equal(withField[sku], slugs) {
			t.Fatalf("%s: formerSlugs %v, want %v", sku, withField[sku], slugs)
		}
	}
}
