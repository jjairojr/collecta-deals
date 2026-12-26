package api

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"
)

func listCancellations(t *testing.T, s *Server) cancellationsResponse {
	t.Helper()
	rec := queueCall(t, http.MethodGet, "/api/trades/cancellations", "", "", s.handleTradesCancellations)
	if rec.Code != http.StatusOK {
		t.Fatalf("cancellations = %d: %s", rec.Code, rec.Body.String())
	}
	var out cancellationsResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("body %q: %v", rec.Body.String(), err)
	}
	return out
}

// Sem cancelamento, a lista vem vazia (não null), e ler não cria o arquivo.
func TestCancellationsEmpty(t *testing.T) {
	s, _ := queueServer(t)
	rec := queueCall(t, http.MethodGet, "/api/trades/cancellations", "", "", s.handleTradesCancellations)
	if rec.Code != http.StatusOK || rec.Body.String() != "{\"cancellations\":[]}\n" {
		t.Fatalf("cancellations = %d %q", rec.Code, rec.Body.String())
	}
}

// A lista junta os livros dos jogos e o de acessórios, da mais nova à mais velha,
// com o jogo de cada uma, e ler não mexe no estoque.
func TestCancellationsAcrossLedgersNewestFirst(t *testing.T) {
	s, op := queueServer(t)
	card := createTrade(t, s, "onepiece", ligaItem)
	sellTrade(t, s, card.ID, `{"qty":2,"sellPrice":300,"buyer":"Fulano","channel":"balcao"}`)
	sold := soldIDOther(t, op, card.ID)
	if rec := cancelSale(t, s, sold, `{"option":"devolver","reason":"cliente desistiu","by":"Ana"}`); rec.Code != http.StatusOK {
		t.Fatalf("cancel card = %d: %s", rec.Code, rec.Body.String())
	}
	time.Sleep(5 * time.Millisecond)
	acc := createTrade(t, s, "onepiece", `{"kind":"accessory","name":"Deckbox","qty":1,"buyBRL":30,"manualBRL":50,"status":"holding"}`)
	sellTrade(t, s, acc.ID, `{"sellPrice":50,"buyer":"Beltrano","channel":"liga"}`)
	if rec := cancelSale(t, s, acc.ID, `{"option":"duplicada","reason":"Lançamento duplicado"}`); rec.Code != http.StatusOK {
		t.Fatalf("cancel accessory = %d: %s", rec.Code, rec.Body.String())
	}
	before := ledgerTrades(t, op)

	got := listCancellations(t, s).Cancellations
	if len(got) != 2 {
		t.Fatalf("cancellations = %+v", got)
	}
	if got[0].SaleID != acc.ID || got[0].Game != accessoryGameID || got[0].GameName != accessoryGameLabel || got[0].Option != "duplicada" {
		t.Fatalf("newest = %+v", got[0])
	}
	if got[1].SaleID != sold || got[1].Game != "onepiece" || got[1].Option != "devolver" || got[1].By != "Ana" || got[1].Sale.Qty != 2 {
		t.Fatalf("oldest = %+v", got[1])
	}
	if after := ledgerTrades(t, op); len(after) != len(before) || after[card.ID].Qty != before[card.ID].Qty {
		t.Fatalf("listing changed the ledger: %+v -> %+v", before, after)
	}
}
