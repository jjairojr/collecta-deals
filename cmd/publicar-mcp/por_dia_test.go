package main

import (
	"strings"
	"testing"
	"time"

	"opdeals/internal/adtestq"
)

func weekBudget(week string, cents int64) adtestq.Test {
	c := adtestq.Creative{Path: "/tmp/x.png", SHA256: "a", Kind: "imagem", Text: "texto", Hook: "gancho"}
	return adtestq.Test{Objective: "vendas", Audience: "aberto", Event: "checkout", Link: "https://www.collectatcg.com.br/selado/pokemon",
		BudgetCents: cents, Days: 7, Note: "semana da consolidada", Consolidated: true, Week: week, Creatives: []adtestq.Creative{c}}
}

// Caso do Lote A (domingo, 13/12/2026): sobram R$ 252,70 na semana de 07/12 e a
// de 14/12 já tem R$ 210. R$ 450 em 3 dias, a partir de agora, põe R$ 150 nesta
// semana e R$ 300 na próxima: a conferência passa.
func TestCheckSpreadsBudgetOverWeeks(t *testing.T) {
	f, _, _ := newAdFixture(t)
	f.now = time.Date(2026, 12, 13, 12, 0, 0, 0, saoPaulo)
	if _, err := f.ads.Add(weekBudget("2026-12-07", 64730)); err != nil {
		t.Fatal(err)
	}
	if _, err := f.ads.Add(weekBudget("2026-12-14", 21000)); err != nil {
		t.Fatal(err)
	}
	args := proposeArgs(f.creatives(t), 450)
	args["dias"] = 3
	chk, errText := callTool[proposeOutput](t, f, "conferir_teste", args)
	if errText != "" {
		t.Fatalf("R$ 450 em 3 dias devia passar: %s", errText)
	}
	if chk.SobraSemana != "R$ 102,70" || chk.Verba != "R$ 450,00 em 3 dias" {
		t.Fatalf("conferência = %+v", chk)
	}

	// Com a semana que vem quase cheia, recusa dizendo qual semana não fecha.
	g, _, _ := newAdFixture(t)
	g.now = f.now
	if _, err := g.ads.Add(weekBudget("2026-12-14", 70000)); err != nil {
		t.Fatal(err)
	}
	args = proposeArgs(g.creatives(t), 450)
	args["dias"] = 3
	if _, e := callTool[proposeOutput](t, g, "conferir_teste", args); !strings.Contains(e, "cabem só R$ 200,00 na semana de 14/12 a 20/12, e o teste põe R$ 300,00 nela") {
		t.Fatalf("semana que vem cheia: %q", e)
	}
}
