package api

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"

	"opdeals/internal/logx"
	"opdeals/internal/trades"
)

// oldSiteDate põe uma data antiga no lote, direto no arquivo (só o servidor
// escreve o campo, e o Update mantém a de antes).
func oldSiteDate(t *testing.T, st *trades.Store, id string, at time.Time) trades.Trade {
	t.Helper()
	taken, err := st.Take(func(x trades.Trade) bool { return x.ID == id })
	if err != nil || len(taken) != 1 {
		t.Fatalf("take %s: %v %d", id, err, len(taken))
	}
	taken[0].SiteChangedAt = at
	if err := st.Append(taken); err != nil {
		t.Fatal(err)
	}
	return taken[0]
}

// G1024, nota do Lead: trocar de jogo muda a URL (o slug leva o jogo), então o
// lote vendido que muda de jogo ganha data nova. O lote que fica não muda.
func TestMoveStampsSiteChangedAt(t *testing.T) {
	s, op, _ := twoGameServer(t)
	pkm := s.games["pokemon"].Trades
	item := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Coleção Inventada","qty":3,"buyBRL":110,"status":"holding"}`)
	sellTrade(t, s, item.ID, `{"qty":1,"sellPrice":140,"channel":"balcao","buyer":"Fulano"}`)
	sold := soldIDOther(t, op, item.ID)

	old := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	before := oldSiteDate(t, op, sold, old)
	stay := oldSiteDate(t, op, item.ID, old)

	start := time.Now()
	res := moveTrade(t, s, sold, `{"from":"onepiece","to":"pokemon"}`)
	if res.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(res.Body)
		t.Fatalf("move status = %d: %s", res.StatusCode, body)
	}
	var out trades.Trade
	if err := json.NewDecoder(res.Body).Decode(&out); err != nil {
		t.Fatal(err)
	}
	end := time.Now()

	got := ledgerTrades(t, pkm)[sold]
	if got.SiteChangedAt.Before(start) || got.SiteChangedAt.After(end) {
		t.Fatalf("vendido que mudou de jogo: siteChangedAt = %v, queria entre %v e %v", got.SiteChangedAt, start, end)
	}
	if !out.SiteChangedAt.Equal(got.SiteChangedAt) {
		t.Fatalf("resposta %v, arquivo %v", out.SiteChangedAt, got.SiteChangedAt)
	}
	// Só a data do site e o slug antigo (G1241) mudam: o resto vai como estava.
	if want := trades.Slug("onepiece", before); len(got.FormerSlugs) != 1 || got.FormerSlugs[0] != want {
		t.Fatalf("formerSlugs %v, queria [%s]", got.FormerSlugs, want)
	}
	got.SiteChangedAt = before.SiteChangedAt
	got.FormerSlugs = before.FormerSlugs
	if gb, _ := json.Marshal(got); string(gb) != string(mustJSON(t, before)) {
		t.Fatalf("a troca mudou outro campo:\n%s\n%s", gb, mustJSON(t, before))
	}
	if kept := ledgerTrades(t, op)[item.ID]; !kept.SiteChangedAt.Equal(stay.SiteChangedAt) {
		t.Fatalf("o lote que ficou mudou de data: %v", kept.SiteChangedAt)
	}
}

// Lote antigo, sem data nenhuma, também ganha a data ao mudar de jogo.
func TestMoveStampsALotWithoutDate(t *testing.T) {
	s, op, _ := twoGameServer(t)
	pkm := s.games["pokemon"].Trades
	item := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Caixa Inventada","qty":1,"buyBRL":50,"status":"holding"}`)
	oldSiteDate(t, op, item.ID, time.Time{})

	start := time.Now()
	if res := moveTrade(t, s, item.ID, `{"from":"onepiece","to":"pokemon"}`); res.StatusCode != http.StatusOK {
		t.Fatalf("move status = %d", res.StatusCode)
	}
	if got := ledgerTrades(t, pkm)[item.ID]; got.SiteChangedAt.Before(start) {
		t.Fatalf("sem data antes, siteChangedAt = %v", got.SiteChangedAt)
	}
}

// Se o jogo novo não grava, o lote volta ao de origem com a data de antes.
func TestMoveRollbackKeepsTheOldDate(t *testing.T) {
	s, op, _ := twoGameServer(t)
	item := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Caixa Inventada","qty":1,"buyBRL":50,"status":"holding"}`)
	old := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	oldSiteDate(t, op, item.ID, old)

	// Um arquivo que é pasta: a leitura falha, e o Append do jogo novo também.
	broken := filepath.Join(t.TempDir(), "pasta.json")
	if err := os.Mkdir(broken, 0o755); err != nil {
		t.Fatal(err)
	}
	s.games["pokemon"].Trades = trades.NewStore(broken, logx.New(io.Discard))

	if res := moveTrade(t, s, item.ID, `{"from":"onepiece","to":"pokemon"}`); res.StatusCode != http.StatusInternalServerError {
		t.Fatalf("move status = %d, queria 500", res.StatusCode)
	}
	back, ok := ledgerTrades(t, op)[item.ID]
	if !ok {
		t.Fatal("o lote não voltou ao jogo de origem")
	}
	if !back.SiteChangedAt.Equal(old) {
		t.Fatalf("voltou com siteChangedAt = %v, queria %v", back.SiteChangedAt, old)
	}
}

func mustJSON(t *testing.T, v any) []byte {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return b
}
