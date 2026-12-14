package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"opdeals/internal/trades"
)

func postDelivered(t *testing.T, s *Server, path, id string, handler func(http.ResponseWriter, *http.Request)) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, path, nil)
	req.SetPathValue("id", id)
	rec := httptest.NewRecorder()
	handler(rec, req)
	return rec
}

// stripDelivered zera os campos de entrega, para comparar o resto do lote.
func stripDelivered(t *testing.T, x trades.Trade) string {
	t.Helper()
	x.Delivered, x.DeliveredAt, x.DeliveredUndated = false, time.Time{}, false
	raw, err := json.Marshal(x)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func allLots(t *testing.T, stores ...*trades.Store) map[string]trades.Trade {
	t.Helper()
	out := map[string]trades.Trade{}
	for _, st := range stores {
		all, err := st.List()
		if err != nil {
			t.Fatal(err)
		}
		for _, x := range all {
			out[x.ID] = x
		}
	}
	return out
}

type deliveredReply struct {
	Marked  int `json:"marked"`
	Already int `json:"already"`
	Skipped int `json:"skipped"`
}

// Lote 178: marcar a compra inteira chega em todos os jogos, nos acessórios e
// nos boosters de caixa aberta antes da marca. Só mudam a marca e a data.
func TestPurchaseDeliveredMarksWholeOrder(t *testing.T) {
	s, op, acc := purchaseServer(t)
	pkm := s.games["pokemon"].Trades
	order := newOrder(t, s, `{"date":"2026-12-10","store":"Loja Exemplo","shippingBRL":30}`)
	other := newOrder(t, s, `{"date":"2026-12-10","store":"Outra Loja"}`)

	addItem(t, s, order.ID, "onepiece", `{"number":"OP16-080","name":"Teach","set":"OP16","qty":2,"buyBRL":100,"askBRL":150,"listed":true}`)
	addItem(t, s, order.ID, "pokemon", `{"number":"107","name":"Samurott","set":"SSP","qty":1,"buyBRL":50}`)
	sleeve := addItem(t, s, order.ID, "onepiece", `{"kind":"accessory","name":"Sleeve Exemplo","qty":5,"buyBRL":20}`)
	if sleeve.Kind != trades.KindAccessory {
		t.Fatalf("acessório foi para o livro errado: %+v", sleeve)
	}
	box := addItem(t, s, order.ID, "onepiece", `{"kind":"sealed","number":"OP01-BOX","name":"Caixa Exemplo","qty":1,"buyBRL":240}`)
	booster, err := op.Open(box.ID, 1, 24, trades.Trade{Kind: "sealed", Name: "Booster Exemplo", Number: "OP01-BST"})
	if err != nil {
		t.Fatal(err)
	}
	if booster.Delivered || booster.PurchaseID != order.ID {
		t.Fatalf("booster da caixa aberta antes da marca: %+v", booster)
	}
	old := time.Now().Add(-60 * 24 * time.Hour)
	if err := op.Append([]trades.Trade{
		// Entregue antes do campo existir: segue antigo, sem data.
		{ID: "legado", Name: "Legado", Number: "OP01-001", Qty: 1, BuyBRL: 10, Status: "holding", PurchaseID: order.ID, Delivered: true, CreatedAt: old, UpdatedAt: old},
		// Quantidade zero: não muda.
		{ID: "zerado", Name: "Zerado", Number: "OP01-002", Qty: 0, BuyBRL: 10, Status: "holding", PurchaseID: order.ID, CreatedAt: old, UpdatedAt: old},
	}); err != nil {
		t.Fatal(err)
	}
	outside := addItem(t, s, other.ID, "pokemon", `{"number":"108","name":"Fora","set":"SSP","qty":1,"buyBRL":5}`)

	before := allLots(t, op, pkm, acc)
	start := time.Now()
	rec := postDelivered(t, s, "/api/purchases/"+order.ID+"/delivered", order.ID, s.handlePurchaseDelivered)
	var got deliveredReply
	if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &got) != nil {
		t.Fatalf("marcar compra: %d %s", rec.Code, rec.Body.String())
	}
	if got != (deliveredReply{Marked: 4, Already: 1, Skipped: 1}) {
		t.Fatalf("resposta = %+v, want 4 marcados, 1 já entregue, 1 zerado", got)
	}
	after := allLots(t, op, pkm, acc)
	if len(after) != len(before) {
		t.Fatalf("lotes: %d antes, %d depois", len(before), len(after))
	}
	for id, b := range before {
		a := after[id]
		if stripDelivered(t, a) != stripDelivered(t, b) {
			t.Fatalf("%s mudou além da entrega:\n antes %s\n depois %s", b.Name, stripDelivered(t, b), stripDelivered(t, a))
		}
		switch {
		case id == "legado":
			if !a.Delivered || !a.DeliveredAt.IsZero() || a.DeliveredUndated {
				t.Fatalf("legado ganhou data: %+v", a)
			}
		case id == "zerado" || id == outside.ID:
			if a.Delivered || !a.DeliveredAt.IsZero() {
				t.Fatalf("%s foi marcado: %+v", a.Name, a)
			}
		default:
			if !a.Delivered || a.DeliveredAt.Before(start) || a.DeliveredAt.After(time.Now()) {
				t.Fatalf("%s sem a data de agora: %+v", a.Name, a)
			}
		}
	}

	// Repetir não muda nada.
	rec = postDelivered(t, s, "/api/purchases/"+order.ID+"/delivered", order.ID, s.handlePurchaseDelivered)
	if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &got) != nil || got != (deliveredReply{Already: 5, Skipped: 1}) {
		t.Fatalf("repetir: %d %s", rec.Code, rec.Body.String())
	}
	again := allLots(t, op, pkm, acc)
	for id, a := range after {
		if !again[id].DeliveredAt.Equal(a.DeliveredAt) || !again[id].UpdatedAt.Equal(a.UpdatedAt) {
			t.Fatalf("repetir mudou %s: %s -> %s", a.Name, a.DeliveredAt, again[id].DeliveredAt)
		}
	}

	if rec := postDelivered(t, s, "/api/purchases/nao-existe/delivered", "nao-existe", s.handlePurchaseDelivered); rec.Code != http.StatusNotFound {
		t.Fatalf("compra que não existe: %d", rec.Code)
	}
}

// A rota por lote só marca e mantém a primeira entrega.
func TestTradeDeliveredNarrow(t *testing.T) {
	s, op, acc := purchaseServer(t)
	order := newOrder(t, s, `{"date":"2026-12-10","store":"Loja Exemplo"}`)
	card := addItem(t, s, order.ID, "onepiece", `{"number":"OP16-080","name":"Teach","set":"OP16","qty":2,"buyBRL":100}`)
	sleeve := addItem(t, s, order.ID, "onepiece", `{"kind":"accessory","name":"Sleeve Exemplo","qty":5,"buyBRL":20}`)
	if err := op.Append([]trades.Trade{{ID: "zerado", Name: "Zerado", Number: "OP01-002", Qty: 0, Status: "holding"}}); err != nil {
		t.Fatal(err)
	}
	before := allLots(t, op, acc)

	mark := func(id, query string) (int, trades.Trade) {
		t.Helper()
		rec := postDelivered(t, s, "/api/trades/"+id+"/delivered"+query, id, s.handleTradeDelivered)
		var got trades.Trade
		if rec.Code == http.StatusOK {
			if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
				t.Fatal(err)
			}
		}
		return rec.Code, got
	}
	code, first := mark(card.ID, "?game=onepiece")
	if code != http.StatusOK || !first.Delivered || first.DeliveredAt.IsZero() {
		t.Fatalf("marcar carta: %d %+v", code, first)
	}
	if stripDelivered(t, first) != stripDelivered(t, before[card.ID]) {
		t.Fatalf("carta mudou além da entrega")
	}
	// Desmarcar pela edição e marcar de novo pela rota: a data fica.
	if _, err := op.Update(card.ID, func(x *trades.Trade) { x.Delivered = false }); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		code, again := mark(card.ID, "?game=onepiece")
		if code != http.StatusOK || !again.Delivered || !again.DeliveredAt.Equal(first.DeliveredAt) {
			t.Fatalf("marcar de novo: %d %+v, want data %s", code, again, first.DeliveredAt)
		}
	}
	// Acessório é achado sem jogo.
	if code, got := mark(sleeve.ID, ""); code != http.StatusOK || !got.Delivered || got.Kind != trades.KindAccessory {
		t.Fatalf("marcar acessório: %d %+v", code, got)
	}
	if code, _ := mark("nao-existe", "?game=onepiece"); code != http.StatusNotFound {
		t.Fatalf("lote que não existe: %d", code)
	}
	if code, _ := mark("zerado", "?game=onepiece"); code != http.StatusConflict {
		t.Fatalf("lote zerado: %d", code)
	}
	if z := allLots(t, op)["zerado"]; z.Delivered || z.Qty != 0 {
		t.Fatalf("lote zerado mudou: %+v", z)
	}
}
