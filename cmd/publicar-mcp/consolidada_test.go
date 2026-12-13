package main

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/adtestq"
)

// Campanha consolidada de ponta a ponta: a 1ª semana cria a campanha até o fim
// da semana; a 2ª, aprovada antes, continua o mesmo conjunto 1 hora antes da
// virada, com a verba somada ao gasto, os anúncios ativos levados e o criativo
// novo subindo no mesmo conjunto. Nada é criado de novo no Meta.
func TestConsolidatedWeeksShareOneAdSet(t *testing.T) {
	f, meta, ex := newAdFixture(t) // sexta, 06/11/2026 10h: semana de 02/11
	args := salesArgs(f, t, "checkout")
	args["publico"], args["consolidado"], args["verba_reais"] = "aberto", true, 500
	args["criativos"].([]map[string]any)[0]["link"] = "https://www.collectatcg.com.br/selado/display"
	out, errText := callTool[proposeOutput](t, f, "propor_teste", args)
	if errText != "" {
		t.Fatal(errText)
	}
	if !strings.Contains(out.Consolidada, "02/11 a 08/11") {
		t.Fatalf("saída = %+v", out)
	}
	list, _ := f.ads.List("")
	if len(list) != 1 || !list[0].Consolidated || list[0].Week != "2026-11-02" || list[0].Days != 3 {
		t.Fatalf("guardado = %+v", list)
	}
	approveAds(t, f)
	if err := ex.run(context.Background()); err != nil {
		t.Fatal(err)
	}
	campaigns := meta.find("act_1/campaigns")
	if len(campaigns) != 1 || !strings.HasPrefix(campaigns[0].form["name"], "Collecta consolidada ") {
		t.Fatalf("campanha = %+v", campaigns)
	}
	set := meta.find("act_1/adsets")[0].form
	weekEnd := time.Date(2026, 11, 9, 0, 0, 0, 0, saoPaulo)
	if end, _ := time.Parse(time.RFC3339, set["end_time"]); set["lifetime_budget"] != "50000" || !end.Equal(weekEnd) {
		t.Fatalf("conjunto = %+v", set)
	}
	first, _ := f.ads.List(adtestq.StatusRunning)
	ads := first[0].Meta.Ads

	// A semana que vem: 1 criativo novo, R$ 600 no teto da semana que vem.
	next := salesArgs(f, t, "checkout")
	img := f.file(t, "arte-semana-2.png", "imagem semana 2")
	next["publico"], next["consolidado"], next["semana"], next["verba_reais"] = "aberto", true, "proxima", 600
	next["criativos"] = []map[string]any{{"arquivo": img, "texto": "Booster Box no Pix", "gancho": "booster box", "link": "https://www.collectatcg.com.br/selado/booster-box"}}
	if _, errText := callTool[proposeOutput](t, f, "propor_teste", next); errText != "" {
		t.Fatal(errText)
	}
	approveAds(t, f)

	// Sábado: ainda não é hora de continuar. O corte da semana 1 segue normal.
	f.now = time.Date(2026, 11, 7, 20, 0, 0, 0, saoPaulo)
	meta.insights = []insightRow{
		adRow(t, ads[0].ID, 120, 3, 40),
		adRow(t, ads[1].ID, 100, 1, 30),
		adRow(t, ads[2].ID, 60, 0, 10),
	}
	if err := ex.run(context.Background()); err != nil {
		t.Fatal(err)
	}
	if approved, _ := f.ads.List(adtestq.StatusApproved); len(approved) != 1 {
		t.Fatalf("a semana que vem subiu antes da hora: %+v", approved)
	}
	if running, _ := f.ads.List(adtestq.StatusRunning); !running[0].Meta.Ads[2].Paused {
		t.Fatalf("corte da semana 1 = %+v", running[0].Meta.Ads)
	}

	// Domingo 23h10: continua o conjunto.
	f.now = time.Date(2026, 11, 8, 23, 10, 0, 0, saoPaulo)
	if err := ex.run(context.Background()); err != nil {
		t.Fatal(err)
	}
	if n := len(meta.find("act_1/campaigns")); n != 1 || len(meta.find("act_1/adsets")) != 1 {
		t.Fatalf("criou campanha ou conjunto de novo: %d", n)
	}
	adSetID := first[0].Meta.AdSetID
	var update map[string]string
	meta.mu.Lock()
	for _, c := range meta.calls {
		if c.method == http.MethodPost && c.path == adSetID && c.form["lifetime_budget"] != "" {
			update = c.form
		}
	}
	meta.mu.Unlock()
	nextEnd := time.Date(2026, 11, 16, 0, 0, 0, 0, saoPaulo)
	if end, _ := time.Parse(time.RFC3339, update["end_time"]); update["lifetime_budget"] != "88000" || !end.Equal(nextEnd) {
		t.Fatalf("conjunto não recebeu gasto (R$ 280) + verba nova (R$ 600) até o fim da semana: %+v", update)
	}
	running, _ := f.ads.List(adtestq.StatusRunning)
	if len(running) != 1 {
		t.Fatalf("no ar = %+v", running)
	}
	w2 := running[0]
	if w2.Meta.ContinuesFrom != first[0].ID || w2.Meta.AdSetID != adSetID || w2.Meta.BaseSpentCents != 28000 || !w2.EndsAt.Equal(nextEnd) {
		t.Fatalf("semana 2 = %+v", w2.Meta)
	}
	// 2 anúncios vieram ativos (o pausado ficou para trás) e o criativo novo subiu.
	if len(w2.Meta.Ads) != 3 || w2.Meta.Ads[0].ID != ads[0].ID || w2.Meta.Ads[1].ID != ads[1].ID || len(w2.Creatives) != 3 || w2.Creatives[1].CarriedFrom != first[0].ID {
		t.Fatalf("anúncios da semana 2 = %+v / %+v", w2.Meta.Ads, w2.Creatives)
	}
	newAds := meta.find("act_1/ads")
	if last := newAds[len(newAds)-1].form; last["adset_id"] != adSetID || last["status"] != "ACTIVE" {
		t.Fatalf("criativo novo = %+v", last)
	}
	done, _ := f.ads.List(adtestq.StatusDone)
	if len(done) != 1 || done[0].SpentCents == nil || *done[0].SpentCents != 28000 || !strings.Contains(done[0].Summary, "Continua no teste "+w2.ID) || !strings.Contains(done[0].Summary, "R$ 280.00 gastos") {
		t.Fatalf("semana 1 fechada = %+v", done)
	}

	// Teto: a semana 1 conta R$ 280 na semana dela; a semana 2, R$ 600 na dela.
	if left, _ := f.ads.AvailableInWeek("2026-11-09"); left != 30000 {
		t.Fatalf("sobra da semana 2 = %d", left)
	}
	status, _ := callTool[adStatusOutput](t, f, "testes_anuncio", nil)
	var item adStatusItem
	for _, x := range status.Testes {
		if x.ID == w2.ID {
			item = x
		}
	}
	if item.Continua != first[0].ID || item.Consolidada == "" || len(item.Produtos) != 3 || item.Anuncios[0].VeioDe != first[0].ID || item.Anuncios[0].Link != "https://www.collectatcg.com.br/selado/display" {
		t.Fatalf("testes_anuncio = %+v", item)
	}
}

// Sem a semana seguinte aprovada, o conjunto para no fim da semana e o teste fecha
// com o gasto real; uma semana aprovada depois cria campanha nova.
func TestConsolidatedEndsWithoutNextWeek(t *testing.T) {
	f, meta, ex := newAdFixture(t)
	args := salesArgs(f, t, "checkout")
	args["consolidado"], args["verba_reais"] = true, 300
	if _, errText := callTool[proposeOutput](t, f, "propor_teste", args); errText != "" {
		t.Fatal(errText)
	}
	approveAds(t, f)
	if err := ex.run(context.Background()); err != nil {
		t.Fatal(err)
	}
	running, _ := f.ads.List(adtestq.StatusRunning)
	meta.insights = []insightRow{adRow(t, running[0].Meta.Ads[0].ID, 150, 2, 10)}
	f.now = time.Date(2026, 11, 9, 1, 30, 0, 0, saoPaulo)
	if err := ex.run(context.Background()); err != nil {
		t.Fatal(err)
	}
	done, _ := f.ads.List(adtestq.StatusDone)
	if len(done) != 1 || *done[0].SpentCents != 15000 {
		t.Fatalf("fechou = %+v", done)
	}
}

// Teste comum de R$ 450 (R$ 150 por dia por 3 dias, CEO Collecta 13/12/2026) é aceito.
func TestPlainTestUpTo450(t *testing.T) {
	f, _, _ := newAdFixture(t)
	args := salesArgs(f, t, "checkout")
	args["verba_reais"], args["dias"] = 450, 3
	if _, errText := callTool[proposeOutput](t, f, "conferir_teste", args); errText != "" {
		t.Fatalf("conferir R$ 450: %q", errText)
	}
	if _, errText := callTool[proposeOutput](t, f, "propor_teste", args); errText != "" {
		t.Fatalf("propor R$ 450: %q", errText)
	}
}

func TestConsolidatedRefused(t *testing.T) {
	f, _, _ := newAdFixture(t)
	follow := proposeArgs(f.creatives(t), 100)
	follow["consolidado"] = true
	if _, errText := callTool[proposeOutput](t, f, "propor_teste", follow); !strings.Contains(errText, "consolidado só existe em vendas") {
		t.Fatalf("seguidores consolidado: %q", errText)
	}
	big := salesArgs(f, t, "checkout")
	big["verba_reais"] = 600
	if _, errText := callTool[proposeOutput](t, f, "propor_teste", big); !strings.Contains(errText, "verba_reais vai de 30 a 450") {
		t.Fatalf("teste comum com R$ 600: %q", errText)
	}
	big["consolidado"], big["verba_reais"] = true, 950
	if _, errText := callTool[proposeOutput](t, f, "propor_teste", big); !strings.Contains(errText, "verba_reais vai de 30 a 900") {
		t.Fatalf("consolidado com R$ 950: %q", errText)
	}
	week := salesArgs(f, t, "checkout")
	week["semana"] = "proxima"
	if _, errText := callTool[proposeOutput](t, f, "propor_teste", week); !strings.Contains(errText, "semana só existe com consolidado") {
		t.Fatalf("semana sem consolidado: %q", errText)
	}
}

// Se o painel não registra a semana nova, o conjunto volta à verba e à data da
// semana anterior (nada da verba nova é gasto sem registro) e a rodada seguinte
// continua de novo.
func TestConsolidatedRevertsWhenPanelFails(t *testing.T) {
	f, meta, ex := newAdFixture(t)
	args := salesArgs(f, t, "checkout")
	args["consolidado"], args["verba_reais"] = true, 500
	if _, errText := callTool[proposeOutput](t, f, "propor_teste", args); errText != "" {
		t.Fatal(errText)
	}
	approveAds(t, f)
	if err := ex.run(context.Background()); err != nil {
		t.Fatal(err)
	}
	first, _ := f.ads.List(adtestq.StatusRunning)
	next := salesArgs(f, t, "checkout")
	next["consolidado"], next["semana"], next["verba_reais"] = true, "proxima", 400
	next["criativos"] = next["criativos"].([]map[string]any)[:1]
	if _, errText := callTool[proposeOutput](t, f, "propor_teste", next); errText != "" {
		t.Fatal(errText)
	}
	approveAds(t, f)
	meta.insights = []insightRow{adRow(t, first[0].Meta.Ads[0].ID, 120, 1, 10)}
	f.now = time.Date(2026, 11, 8, 23, 30, 0, 0, saoPaulo)
	f.failStarted = 1
	if err := ex.run(context.Background()); err == nil {
		t.Fatal("o painel falhou e a rodada não reclamou")
	}
	var budgets []string
	meta.mu.Lock()
	for _, c := range meta.calls {
		if c.method == http.MethodPost && c.path == first[0].Meta.AdSetID && c.form["lifetime_budget"] != "" {
			budgets = append(budgets, c.form["lifetime_budget"])
		}
	}
	meta.mu.Unlock()
	if strings.Join(budgets, ",") != "52000,50000" {
		t.Fatalf("verbas mandadas ao conjunto = %v (queria 120+400 e a volta para 500)", budgets)
	}
	if approved, _ := f.ads.List(adtestq.StatusApproved); len(approved) != 1 {
		t.Fatalf("a semana nova devia seguir aprovada: %+v", approved)
	}
	if err := ex.run(context.Background()); err != nil {
		t.Fatal(err)
	}
	running, _ := f.ads.List(adtestq.StatusRunning)
	if len(running) != 1 || running[0].Meta.ContinuesFrom != first[0].ID {
		t.Fatalf("na rodada seguinte = %+v", running)
	}
}
