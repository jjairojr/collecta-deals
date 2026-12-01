package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"opdeals/internal/trades"
)

func postPrices(t *testing.T, h http.HandlerFunc, body string) (int, []string) {
	t.Helper()
	rec := httptest.NewRecorder()
	h(rec, httptest.NewRequest(http.MethodPost, "/api/trades/x?game=pokemon", strings.NewReader(body)))
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d: %s", rec.Code, rec.Body.String())
	}
	var out struct {
		Updated int      `json:"updated"`
		Refused []string `json:"refused"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out.Updated, out.Refused
}

// O lote da reprecificação da Liga (sem cardBRL) muda a carta crua e não encosta
// na slab de mesmo número.
func TestRawPriceDoesNotReachSlab(t *testing.T) {
	s, _, _ := twoGameServer(t)
	store := s.games["pokemon"].Trades
	raw, err := store.Add(trades.Trade{Number: "170", Name: "Squirtle", Set: "MEW", Condition: "NM", Qty: 1, Status: "holding"})
	if err != nil {
		t.Fatal(err)
	}
	slab, err := store.Add(trades.Trade{Number: "170", Name: "Squirtle", Set: "MEW", Condition: "PSA 10", Qty: 1, Status: "holding"})
	if err != nil {
		t.Fatal(err)
	}
	card := 3565.0
	if _, err := store.SetListings(map[string]trades.Listing{
		raw.ID:  {AskBRL: 480.06, Listed: true},
		slab.ID: {AskBRL: 3100, Listed: true, CardBRL: &card},
	}); err != nil {
		t.Fatal(err)
	}
	get := func(id string) trades.Trade {
		all, _ := store.List()
		for _, tr := range all {
			if tr.ID == id {
				return tr
			}
		}
		t.Fatalf("sumiu %s", id)
		return trades.Trade{}
	}

	n, refused := postPrices(t, s.handleTradesListings, `{"items":[{"id":"`+raw.ID+`","askBRL":429.99,"listed":true},{"id":"`+slab.ID+`","askBRL":429.99,"listed":true}]}`)
	if n != 1 || len(refused) != 1 || refused[0] != slab.ID {
		t.Fatalf("updated %d refused %v", n, refused)
	}
	if got := get(raw.ID); got.AskBRL != 429.99 {
		t.Fatalf("crua = %v", got.AskBRL)
	}
	if got := get(slab.ID); got.AskBRL != 3100 || got.CardBRL != 3565 || !got.Listed {
		t.Fatalf("slab mudou: %+v", got)
	}

	n, refused = postPrices(t, s.handleTradesLiga, `{"items":[{"id":"`+slab.ID+`","ligaListed":true,"ligaQty":1,"ligaPriceBRL":429.99}]}`)
	if n != 0 || len(refused) != 1 || get(slab.ID).LigaPriceBRL != 0 {
		t.Fatalf("Liga da slab: updated %d refused %v", n, refused)
	}
	if n, refused = postPrices(t, s.handleTradesLiga, `{"items":[{"id":"`+slab.ID+`","ligaListed":true,"ligaQty":1,"ligaPriceBRL":3444.44}]}`); n != 1 || refused != nil {
		t.Fatalf("Liga certa recusada: %d %v", n, refused)
	}
	if n, refused = postPrices(t, s.handleTradesLiga, `{"items":[{"id":"`+slab.ID+`","ligaListed":false}]}`); n != 1 || refused != nil {
		t.Fatalf("tirar da Liga recusado: %d %v", n, refused)
	}

	// Desconto de verdade, sem o cartão, passa; queda grande só pela tela, que manda os dois preços.
	if n, refused = postPrices(t, s.handleTradesListings, `{"items":[{"id":"`+slab.ID+`","askBRL":2800,"listed":true}]}`); n != 1 || refused != nil || get(slab.ID).AskBRL != 2800 {
		t.Fatalf("desconto recusado: %d %v", n, refused)
	}
	if n, refused = postPrices(t, s.handleTradesListings, `{"items":[{"id":"`+slab.ID+`","askBRL":1000,"cardBRL":1150,"listed":true}]}`); n != 1 || refused != nil || get(slab.ID).AskBRL != 1000 {
		t.Fatalf("preço da tela recusado: %d %v", n, refused)
	}
}
