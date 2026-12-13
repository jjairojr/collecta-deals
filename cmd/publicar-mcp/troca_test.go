package main

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"opdeals/internal/adtestq"
)

// liveTest sobe um teste de 3 criativos (R$ 100) e devolve ele no ar.
func liveTest(t *testing.T, f *fixture, ex *executor) adtestq.Test {
	t.Helper()
	if _, errText := callTool[proposeOutput](t, f, "propor_teste", proposeArgs(f.creatives(t), 100)); errText != "" {
		t.Fatal(errText)
	}
	approveAds(t, f)
	if err := ex.run(context.Background()); err != nil {
		t.Fatal(err)
	}
	running, _ := f.ads.List(adtestq.StatusRunning)
	if len(running) != 1 || len(running[0].Meta.Ads) != 3 {
		t.Fatalf("no ar = %+v", running)
	}
	return running[0]
}

func switchLiveSwap(t *testing.T, f *fixture, on bool) {
	t.Helper()
	p := filepath.Join(f.data, liveSwapSwitch)
	if !on {
		_ = os.Remove(p)
		return
	}
	if err := os.MkdirAll(f.data, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte("liberado pelo Jairo\n"), 0o644); err != nil {
		t.Fatal(err)
	}
}

func addArgs(id, file, review string) map[string]any {
	return map[string]any{
		"teste":    id,
		"criativo": map[string]any{"arquivo": file, "texto": "Booster 30 anos no Pix", "gancho": "preço no Pix 2"},
		"revisao":  review,
	}
}

func TestLiveSwapOffChangesNothing(t *testing.T) {
	f, meta, ex := newAdFixture(t)
	live := liveTest(t, f, ex)
	img := f.file(t, "nova.png", "imagem nova")
	if _, errText := callTool[addCreativeOutput](t, f, "adicionar_criativo", addArgs(live.ID, img, "Revisão af84d1b1 APROVADO")); !strings.Contains(errText, "desligada") {
		t.Fatalf("erro = %q", errText)
	}
	if _, errText := callTool[pauseCreativeOutput](t, f, "pausar_criativo", map[string]any{"teste": live.ID, "criativo": 1, "motivo": "perdeu"}); !strings.Contains(errText, "desligada") {
		t.Fatalf("erro = %q", errText)
	}
	// Um pedido gravado direto no painel também não anda com a chave desligada.
	if _, err := f.ads.AskPause(live.ID, 0, "perdeu"); err != nil {
		t.Fatal(err)
	}
	before := meta.statusPosts("PAUSED")
	if err := ex.run(context.Background()); err != nil {
		t.Fatal(err)
	}
	running, _ := f.ads.List(adtestq.StatusRunning)
	if len(running[0].Creatives) != 3 || running[0].Meta.Ads[0].Paused || meta.statusPosts("PAUSED") != before {
		t.Fatalf("mudou com a chave desligada: %+v", running[0])
	}
}

func TestAddCreativeGoesLiveInSameAdSet(t *testing.T) {
	f, meta, ex := newAdFixture(t)
	live := liveTest(t, f, ex)
	switchLiveSwap(t, f, true)
	img := f.file(t, "nova.png", "imagem nova")
	if _, errText := callTool[addCreativeOutput](t, f, "adicionar_criativo", addArgs(live.ID, img, "aprovado, sem id")); !strings.Contains(errText, "Revisão") {
		t.Fatalf("sem registro da Revisão devia recusar: %q", errText)
	}
	out, errText := callTool[addCreativeOutput](t, f, "adicionar_criativo", addArgs(live.ID, img, "Revisão af84d1b1 APROVADO 04/12"))
	if errText != "" {
		t.Fatal(errText)
	}
	if out.Criativo != 4 || out.Ativos != 3 || !strings.Contains(out.Verba, "R$ 100,00") {
		t.Fatalf("saída = %+v", out)
	}
	if _, errText := callTool[addCreativeOutput](t, f, "adicionar_criativo", addArgs(live.ID, img, "Revisão af84d1b1 APROVADO")); !strings.Contains(errText, "já está no teste") {
		t.Fatalf("repetido devia recusar: %q", errText)
	}
	status, _ := callTool[adStatusOutput](t, f, "testes_anuncio", map[string]any{})
	if len(status.Testes) != 1 || len(status.Testes[0].EsperandoSubir) != 1 || !strings.HasPrefix(status.Testes[0].EsperandoSubir[0], "4. ") {
		t.Fatalf("esperando = %+v", status.Testes)
	}
	campaigns, adsets := len(meta.find("act_1/campaigns")), len(meta.find("act_1/adsets"))
	if err := ex.run(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(meta.find("act_1/campaigns")) != campaigns || len(meta.find("act_1/adsets")) != adsets {
		t.Fatal("criou campanha ou conjunto novo")
	}
	ads := meta.find("act_1/ads")
	last := ads[len(ads)-1].form
	if len(ads) != 4 || last["adset_id"] != live.Meta.AdSetID || last["status"] != "ACTIVE" || !strings.Contains(last["name"], "preço no Pix 2") {
		t.Fatalf("anúncio novo = %+v", ads)
	}
	running, _ := f.ads.List(adtestq.StatusRunning)
	got := running[0]
	if len(got.Meta.Ads) != 4 || got.Meta.Ads[3].Creative != 3 || len(adtestq.Pending(got)) != 0 || got.BudgetCents != 10000 || !got.EndsAt.Equal(live.EndsAt) {
		t.Fatalf("teste = %+v", got)
	}
	if got.Creatives[3].Review != "Revisão af84d1b1 APROVADO 04/12" {
		t.Fatalf("registro da Revisão = %q", got.Creatives[3].Review)
	}
	if p := f.pushed(); p[len(p)-1].title != "Criativo novo no teste" {
		t.Fatalf("aviso = %+v", p[len(p)-1])
	}
	// Nada sobe de novo na rodada seguinte.
	if err := ex.run(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(meta.find("act_1/ads")) != 4 {
		t.Fatal("subiu o mesmo criativo duas vezes")
	}
}

func TestAddCreativeLimitAndChangedFile(t *testing.T) {
	f, _, ex := newAdFixture(t)
	live := liveTest(t, f, ex)
	switchLiveSwap(t, f, true)
	a := f.file(t, "n1.png", "um")
	b := f.file(t, "n2.png", "dois")
	c := f.file(t, "n3.png", "três")
	for _, file := range []string{a, b} {
		if _, errText := callTool[addCreativeOutput](t, f, "adicionar_criativo", addArgs(live.ID, file, "Revisão 0e86ead7 aprovado")); errText != "" {
			t.Fatal(errText)
		}
	}
	// 3 no ar + 2 esperando = 5: o sexto espera uma pausa.
	if _, errText := callTool[addCreativeOutput](t, f, "adicionar_criativo", addArgs(live.ID, c, "Revisão 0e86ead7 aprovado")); !strings.Contains(errText, "pause um antes") {
		t.Fatalf("limite: %q", errText)
	}
	running, _ := f.ads.List(adtestq.StatusRunning)
	if err := os.WriteFile(running[0].Creatives[4].Path, []byte("trocado"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := ex.run(context.Background()); err != nil {
		t.Fatal(err)
	}
	running, _ = f.ads.List(adtestq.StatusRunning)
	got := running[0]
	if len(got.Meta.Ads) != 4 || len(got.Meta.Refused) != 1 || got.Meta.Refused[0].Creative != 4 || !strings.Contains(got.Meta.Refused[0].Reason, "mudou depois da Revisão") {
		t.Fatalf("teste = %+v", got.Meta)
	}
}

func TestPauseCreativeKeepsOneActive(t *testing.T) {
	f, meta, ex := newAdFixture(t)
	live := liveTest(t, f, ex)
	switchLiveSwap(t, f, true)
	pause := func(n int) (pauseCreativeOutput, string) {
		return callTool[pauseCreativeOutput](t, f, "pausar_criativo", map[string]any{"teste": live.ID, "criativo": n, "motivo": "R$ 30 gastos e nenhum resultado"})
	}
	if out, errText := pause(1); errText != "" || out.Ficam != 2 {
		t.Fatalf("pausa 1: %+v %q", out, errText)
	}
	if out, errText := pause(2); errText != "" || out.Ficam != 1 {
		t.Fatalf("pausa 2: %+v %q", out, errText)
	}
	if _, errText := pause(3); !strings.Contains(errText, "último anúncio ativo") {
		t.Fatalf("o último devia ficar: %q", errText)
	}
	if _, errText := pause(9); !strings.Contains(errText, "não existe") {
		t.Fatalf("criativo inexistente: %q", errText)
	}
	status, _ := callTool[adStatusOutput](t, f, "testes_anuncio", map[string]any{})
	ads := status.Testes[0].Anuncios
	if ads[0].Numero != 1 || !ads[0].PausaPedida || !ads[1].PausaPedida || ads[2].PausaPedida {
		t.Fatalf("pausas pedidas = %+v", ads)
	}
	before := meta.statusPosts("PAUSED")
	if err := ex.run(context.Background()); err != nil {
		t.Fatal(err)
	}
	if meta.statusPosts("PAUSED") != before+2 {
		t.Fatalf("pausou %d no Meta", meta.statusPosts("PAUSED")-before)
	}
	running, _ := f.ads.List(adtestq.StatusRunning)
	got := running[0]
	if !got.Meta.Ads[0].Paused || !got.Meta.Ads[1].Paused || got.Meta.Ads[2].Paused || len(got.PauseAsks) != 0 || !strings.Contains(got.Meta.Ads[0].Reason, "pausado pelo Tráfego") {
		t.Fatalf("teste = %+v", got)
	}
	if c := meta.object(live.Meta.CampaignID); c.status != "ACTIVE" {
		t.Fatalf("a campanha mudou: %s", c.status)
	}
	if _, errText := pause(3); !strings.Contains(errText, "último anúncio ativo") {
		t.Fatalf("o último devia ficar: %q", errText)
	}
}

func TestPausedCampaignFinishesWithRealSpend(t *testing.T) {
	f, meta, ex := newAdFixture(t)
	f.now = time.Date(2026, 11, 2, 10, 0, 0, 0, saoPaulo) // segunda: os dias do teste ficam todos nesta semana
	live := liveTest(t, f, ex)
	before, _ := f.ads.Available()
	meta.insights = []insightRow{
		{AdID: live.Meta.Ads[0].ID, Spend: "12.50", Clicks: "9"},
		{AdID: live.Meta.Ads[1].ID, Spend: "7.50", Clicks: "3"},
	}
	// Trocado no meio da semana: alguém pausou a campanha no Meta.
	meta.object(live.Meta.CampaignID).status = "PAUSED"
	if err := ex.run(context.Background()); err != nil {
		t.Fatal(err)
	}
	done, _ := f.ads.List(adtestq.StatusDone)
	if len(done) != 1 || done[0].SpentCents == nil || *done[0].SpentCents != 2000 || !strings.Contains(done[0].Summary, "Encerrado antes do fim") {
		t.Fatalf("encerrado = %+v", done)
	}
	if after, _ := f.ads.Available(); after != before+10000-2000 {
		t.Fatalf("teto: antes %d, depois %d; o teste devia prender só R$ 20,00", before, after)
	}
}

func TestActiveCampaignKeepsHoldingBudget(t *testing.T) {
	f, _, ex := newAdFixture(t)
	liveTest(t, f, ex)
	if err := ex.run(context.Background()); err != nil {
		t.Fatal(err)
	}
	if running, _ := f.ads.List(adtestq.StatusRunning); len(running) != 1 {
		t.Fatal("campanha ativa não pode encerrar antes do fim")
	}
}
