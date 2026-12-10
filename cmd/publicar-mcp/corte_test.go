package main

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"opdeals/internal/adtestq"
)

// Corte automático com piso (Jairo, 10/12/2026: nenhum criativo é cortado antes
// de cerca de R$ 50 gastos sem checkout; a regra do dobro só compara quem passou
// do piso) e as respostas da Coordenação Tráfego do mesmo dia.

// adRow monta a linha de insights de um anúncio: gasto, checkouts e visitas.
func adRow(t *testing.T, id string, spend float64, checkouts, visits int) insightRow {
	t.Helper()
	var r insightRow
	body := fmt.Sprintf(`{"ad_id":%q,"spend":"%.2f","clicks":"%d","actions":[{"action_type":"omni_initiated_checkout","value":"%d"},{"action_type":"landing_page_view","value":"%d"}]}`, id, spend, visits*2, checkouts, visits)
	if err := json.Unmarshal([]byte(body), &r); err != nil {
		t.Fatal(err)
	}
	return r
}

// liveCheckoutTest sobe um teste de vendas otimizando checkout com 4 criativos e
// devolve os anúncios no ar.
func liveCheckoutTest(t *testing.T, change func(map[string]any)) (*fixture, *fakeMeta, *executor, []adtestq.MetaAd) {
	t.Helper()
	f, meta, ex := newAdFixture(t)
	args := salesArgs(f, t, "checkout")
	cs := args["criativos"].([]map[string]any)
	img := f.file(t, "arte-2.png", "imagem dois")
	args["criativos"] = append(cs, map[string]any{"arquivo": img, "texto": "Display 30 anos no Pix", "gancho": "display"})
	args["verba_reais"] = 300
	if change != nil {
		change(args)
	}
	if _, errText := callTool[proposeOutput](t, f, "propor_teste", args); errText != "" {
		t.Fatal(errText)
	}
	approveAds(t, f)
	if err := ex.run(context.Background()); err != nil {
		t.Fatal(err)
	}
	running, _ := f.ads.List(adtestq.StatusRunning)
	if len(running) != 1 || len(running[0].Meta.Ads) != 4 {
		t.Fatalf("no ar = %+v", running)
	}
	return f, meta, ex, running[0].Meta.Ads
}

func reviewWith(t *testing.T, f *fixture, meta *fakeMeta, ex *executor, rows []insightRow) adtestq.Test {
	t.Helper()
	meta.insights = rows
	if err := ex.run(context.Background()); err != nil {
		t.Fatal(err)
	}
	running, _ := f.ads.List(adtestq.StatusRunning)
	if len(running) != 1 {
		t.Fatalf("no ar = %+v", running)
	}
	return running[0]
}

func pausedOf(t adtestq.Test) []bool {
	out := make([]bool, len(t.Meta.Ads))
	for i, ad := range t.Meta.Ads {
		out[i] = ad.Paused
	}
	return out
}

// Abaixo do piso ninguém sai, nem sem checkout e nem custando mais que o dobro.
func TestCutWaitsForTheFloor(t *testing.T) {
	f, meta, ex, ads := liveCheckoutTest(t, nil)
	got := reviewWith(t, f, meta, ex, []insightRow{
		adRow(t, ads[0].ID, 49, 5, 30),
		adRow(t, ads[1].ID, 49, 0, 2),
		adRow(t, ads[2].ID, 49, 1, 10),
		adRow(t, ads[3].ID, 30, 0, 0),
	})
	if fmt.Sprint(pausedOf(got)) != "[false false false false]" || meta.statusPosts("PAUSED") != 0 {
		t.Fatalf("cortou antes do piso: %+v", got.Meta.Ads)
	}
	if got.Meta.CutMetric != "checkout iniciado" || got.Meta.Ads[0].Judged != 5 {
		t.Fatalf("medida do corte = %q %+v", got.Meta.CutMetric, got.Meta.Ads[0])
	}
}

// Ninguém com checkout: sai quem passou do piso com 0 checkout, mesmo sem
// vencedor. Visita nunca corta; só escolhe quem fica quando sobrariam menos de 2.
func TestCutWithoutAnyCheckoutUsesVisitsOnlyToKeep(t *testing.T) {
	f, meta, ex, ads := liveCheckoutTest(t, nil)
	got := reviewWith(t, f, meta, ex, []insightRow{
		adRow(t, ads[0].ID, 60, 0, 30), // passou, 2,00 por visita: fica
		adRow(t, ads[1].ID, 55, 0, 5),  // passou, 11,00 por visita: sai
		adRow(t, ads[2].ID, 30, 0, 0),  // abaixo do piso: fica
		adRow(t, ads[3].ID, 52, 0, 0),  // passou, sem visita: sai primeiro
	})
	if fmt.Sprint(pausedOf(got)) != "[false true false true]" {
		t.Fatalf("pausas = %+v", got.Meta.Ads)
	}
	if !strings.Contains(got.Meta.Ads[3].Reason, "sem checkout iniciado") || !strings.Contains(got.Meta.Ads[3].Reason, "piso do corte: R$ 50.00") {
		t.Fatalf("motivo = %q", got.Meta.Ads[3].Reason)
	}
	// O resumo segue em visitas (régua de sempre), mas o corte contou checkout.
	if got.Meta.Metric != "visitas à página" || got.Meta.CutMetric != "checkout iniciado" {
		t.Fatalf("métricas = %q / %q", got.Meta.Metric, got.Meta.CutMetric)
	}
	status, _ := callTool[adStatusOutput](t, f, "testes_anuncio", nil)
	if status.Testes[0].Corte != "por anúncio, só depois de R$ 50,00 gastos" || status.Testes[0].Anuncios[0].Corte != "0 checkout iniciado" {
		t.Fatalf("testes_anuncio = %+v", status.Testes[0])
	}
}

// Todos passaram do piso sem checkout: ficam os 2 de menor custo por visita.
func TestCutKeepsTwoCheapestPerVisit(t *testing.T) {
	f, meta, ex, ads := liveCheckoutTest(t, nil)
	got := reviewWith(t, f, meta, ex, []insightRow{
		adRow(t, ads[0].ID, 60, 0, 6),  // 10,00
		adRow(t, ads[1].ID, 60, 0, 20), // 3,00
		adRow(t, ads[2].ID, 60, 0, 0),  // sem visita
		adRow(t, ads[3].ID, 60, 0, 30), // 2,00
	})
	if fmt.Sprint(pausedOf(got)) != "[true false true false]" {
		t.Fatalf("pausas = %+v", got.Meta.Ads)
	}
}

// A regra do dobro só compara quem passou do piso: um anúncio barato que ainda
// não chegou ao piso não vira a régua.
func TestDoubleRuleOnlyBetweenAdsPastTheFloor(t *testing.T) {
	f, meta, ex, ads := liveCheckoutTest(t, nil)
	got := reviewWith(t, f, meta, ex, []insightRow{
		adRow(t, ads[0].ID, 60, 5, 30), // 12,00 por checkout: o melhor acima do piso
		adRow(t, ads[1].ID, 55, 1, 20), // 55,00: mais que o dobro de 12, sai
		adRow(t, ads[2].ID, 20, 4, 10), // 5,00, mas abaixo do piso: não é régua nem sai
		adRow(t, ads[3].ID, 40, 1, 5),  // 40,00, abaixo do piso: fica
	})
	if fmt.Sprint(pausedOf(got)) != "[false true false false]" {
		t.Fatalf("pausas = %+v", got.Meta.Ads)
	}
	if !strings.Contains(got.Meta.Ads[1].Reason, "mais que o dobro do melhor (R$ 12.00)") {
		t.Fatalf("motivo = %q", got.Meta.Ads[1].Reason)
	}
}

// O piso vem do teste, e o corte por anúncio pode ser desligado.
func TestCutFloorAndSwitchPerTest(t *testing.T) {
	f, meta, ex, ads := liveCheckoutTest(t, func(a map[string]any) { a["corte_minimo_reais"] = 20 })
	got := reviewWith(t, f, meta, ex, []insightRow{
		adRow(t, ads[0].ID, 25, 2, 10),
		adRow(t, ads[1].ID, 25, 0, 10),
		adRow(t, ads[2].ID, 25, 1, 10),
		adRow(t, ads[3].ID, 10, 0, 1),
	})
	if fmt.Sprint(pausedOf(got)) != "[false true false false]" || adtestq.CutFloor(got) != 2000 {
		t.Fatalf("piso de R$ 20: %+v", got.Meta.Ads)
	}

	off := false
	f, meta, ex, ads = liveCheckoutTest(t, func(a map[string]any) { a["corte_por_anuncio"] = off })
	got = reviewWith(t, f, meta, ex, []insightRow{
		adRow(t, ads[0].ID, 90, 5, 30),
		adRow(t, ads[1].ID, 90, 0, 1),
		adRow(t, ads[2].ID, 90, 0, 1),
		adRow(t, ads[3].ID, 90, 0, 1),
	})
	if fmt.Sprint(pausedOf(got)) != "[false false false false]" || meta.statusPosts("PAUSED") != 0 || !got.NoAdCut {
		t.Fatalf("corte desligado pausou: %+v", got.Meta.Ads)
	}
	if p := f.pushed(); !strings.Contains(p[0].message, "sem corte automático por anúncio") {
		t.Fatalf("o pedido de aprovação não diz o corte: %q", p[0].message)
	}
}

func TestCutFloorRefusedOutOfRange(t *testing.T) {
	for _, v := range []int{10, 200} {
		f, _, _ := newAdFixture(t)
		args := salesArgs(f, t, "checkout")
		args["corte_minimo_reais"] = v
		if _, errText := callTool[proposeOutput](t, f, "propor_teste", args); !strings.Contains(errText, "corte_minimo_reais vai de 15 a 150") {
			t.Fatalf("piso %d: %q", v, errText)
		}
	}
	if adtestq.Valid(adtestq.Test{CutFloorCents: 1000}) {
		t.Fatal("o painel aceitaria piso fora da faixa")
	}
}
