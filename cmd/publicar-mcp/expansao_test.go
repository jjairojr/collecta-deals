package main

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"opdeals/internal/adtestq"
)

// O que o Meta devolveu no conjunto do remarketing f46ffb em 28/11/2026.
const f46ffbTargeting = `{"age_max":65,"age_min":18,"custom_audiences":[{"id":"111"}],"targeting_relaxation_types":{"lookalike":0,"custom_audience":1},"targeting_automation":{"advantage_audience":0}}`

func customFixture(t *testing.T, audience string) (*fixture, *fakeMeta, *executor) {
	t.Helper()
	f, meta, ex := newAdFixture(t)
	ex.startedWait = time.Millisecond
	env := filepath.Join(t.TempDir(), "anuncios.env")
	if err := os.WriteFile(env, []byte("META_PUBLICO_REMARKETING=111\nMETA_PUBLICO_COMPRADORES=999\nMETA_PUBLICO_SEMELHANTE=555\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	f.app.cfg.AdsEnv = env
	ex.g.cfg.Remarketing, ex.g.cfg.Buyers, ex.g.cfg.Lookalike = []string{"111"}, []string{"999"}, []string{"555"}
	args := proposeArgs(f.creatives(t), 100)
	args["publico"] = audience
	if _, errText := callTool[proposeOutput](t, f, "propor_teste", args); errText != "" {
		t.Fatal(errText)
	}
	approveAds(t, f)
	return f, meta, ex
}

// assertHeld confere que nada ficou no ar e que o teste foi registrado como falho.
func assertHeld(t *testing.T, f *fixture, meta *fakeMeta, want string) {
	t.Helper()
	if cs := meta.campaigns(); len(cs) != 1 || cs[0].status != "PAUSED" {
		t.Fatalf("a campanha devia ficar pausada: %+v", cs)
	}
	failed, _ := f.ads.List(adtestq.StatusFailed)
	if len(failed) != 1 || !strings.Contains(failed[0].Error, want) || failed[0].Meta == nil {
		t.Fatalf("falha registrada = %+v", failed)
	}
	var warned bool
	for _, p := range f.pushed() {
		warned = warned || (p.title == "Teste de anúncio não subiu" && strings.Contains(p.body, want))
	}
	if !warned {
		t.Fatalf("o dono devia ser avisado: %+v", f.pushed())
	}
}

func TestCustomAudiencesSendExpansionOff(t *testing.T) {
	for _, audience := range []string{"remarketing", "semelhante", "clientes"} {
		f, meta, ex := customFixture(t, audience)
		if err := ex.run(context.Background()); err != nil {
			t.Fatalf("%s: %v", audience, err)
		}
		var sent struct {
			Relaxation map[string]int `json:"targeting_relaxation_types"`
		}
		if err := json.Unmarshal([]byte(meta.find("act_1/adsets")[0].form["targeting"]), &sent); err != nil {
			t.Fatal(err)
		}
		ca, ok1 := sent.Relaxation["custom_audience"]
		la, ok2 := sent.Relaxation["lookalike"]
		if !ok1 || !ok2 || ca != 0 || la != 0 {
			t.Fatalf("%s: expansão mandada = %+v", audience, sent.Relaxation)
		}
		if running, _ := f.ads.List(adtestq.StatusRunning); len(running) != 1 || meta.campaigns()[0].status != "ACTIVE" {
			t.Fatalf("%s: com a expansão desligada o teste sobe: %+v", audience, running)
		}
	}
}

func TestOtherAudiencesUnchanged(t *testing.T) {
	_, meta, ex := newAdFixture(t)
	for _, audience := range []string{"brasil", "goiania", "aberto"} {
		tg, err := ex.targeting(context.Background(), audience)
		if err != nil {
			t.Fatal(err)
		}
		if _, ok := tg["targeting_relaxation_types"]; ok {
			t.Errorf("%s não tem público personalizado para expandir", audience)
		}
		if err := ex.checkExpansion(context.Background(), adtestq.Test{Audience: audience}, "conjunto"); err != nil {
			t.Errorf("%s: %v", audience, err)
		}
	}
	if len(meta.find("conjunto")) != 0 {
		t.Fatal("público sem lista não precisa de leitura no Meta")
	}
}

// Caso f46ffb: o Meta devolve custom_audience 1. Nada chega a ser ativado.
func TestExpansionReturnedOnKeepsCampaignPaused(t *testing.T) {
	f, meta, ex := customFixture(t, "remarketing")
	meta.readTargeting = func(string, string) (string, bool) { return f46ffbTargeting, true }
	if err := ex.run(context.Background()); err == nil || !errors.Is(err, errExpansion) {
		t.Fatalf("erro = %v", err)
	}
	assertHeld(t, f, meta, "custom_audience = 1")
	if n := meta.statusPosts("ACTIVE"); n != 0 {
		t.Fatalf("nada podia ser ativado: %d", n)
	}
	// A rodada seguinte não tenta de novo nem cria outra campanha.
	if err := ex.run(context.Background()); err != nil || len(meta.campaigns()) != 1 {
		t.Fatalf("rodada seguinte: %v %+v", err, meta.campaigns())
	}
}

// O Meta liga a expansão só depois de ativar: a segunda conferência pega.
func TestExpansionTurnedOnAfterActivationIsPaused(t *testing.T) {
	f, meta, ex := customFixture(t, "remarketing")
	meta.readTargeting = func(sent, status string) (string, bool) {
		if status == "ACTIVE" {
			return f46ffbTargeting, true
		}
		return sent, true
	}
	if err := ex.run(context.Background()); err == nil || !errors.Is(err, errExpansion) {
		t.Fatalf("erro = %v", err)
	}
	assertHeld(t, f, meta, "custom_audience = 1")
}

func TestExpansionUnknownIsNotTakenAsOff(t *testing.T) {
	// Sem o campo na resposta, o padrão do Meta é ligado: não vale como desligado.
	f, meta, ex := customFixture(t, "semelhante")
	meta.readTargeting = func(string, string) (string, bool) {
		return `{"targeting_automation":{"advantage_audience":0}}`, true
	}
	_ = ex.run(context.Background())
	assertHeld(t, f, meta, "custom_audience não veio")

	// Leitura fora do ar as três vezes: não sobe sem conferir.
	f, meta, ex = customFixture(t, "clientes")
	meta.readTargeting = func(string, string) (string, bool) { return "", false }
	_ = ex.run(context.Background())
	assertHeld(t, f, meta, "não consegui conferir a expansão")

	// Uma falha só é passageira: a segunda leitura resolve.
	f, meta, ex = customFixture(t, "remarketing")
	reads := 0
	meta.readTargeting = func(sent, _ string) (string, bool) { reads++; return sent, reads > 1 }
	if err := ex.run(context.Background()); err != nil {
		t.Fatal(err)
	}
	if running, _ := f.ads.List(adtestq.StatusRunning); len(running) != 1 {
		t.Fatalf("devia subir: %+v", running)
	}
}

// Campanha reaproveitada (painel fora no /started) também é conferida.
func TestReusedCampaignIsCheckedForExpansion(t *testing.T) {
	f, meta, ex := customFixture(t, "remarketing")
	f.failStarted = startedTries
	if err := ex.run(context.Background()); err == nil {
		t.Fatal("a primeira rodada devia acusar o painel fora")
	}
	// Leitura fora do ar: fica pausada, e o teste segue aprovado para tentar de novo.
	meta.readTargeting = func(string, string) (string, bool) { return "", false }
	if err := ex.run(context.Background()); err == nil || errors.Is(err, errExpansion) {
		t.Fatalf("leitura fora do ar = %v", err)
	}
	if approved, _ := f.ads.List(adtestq.StatusApproved); len(approved) != 1 || meta.campaigns()[0].status != "PAUSED" {
		t.Fatalf("devia esperar pausada: %+v %+v", approved, meta.campaigns())
	}
	meta.readTargeting = func(string, string) (string, bool) { return f46ffbTargeting, true }
	if err := ex.run(context.Background()); err == nil || !errors.Is(err, errExpansion) {
		t.Fatalf("erro = %v", err)
	}
	assertHeld(t, f, meta, "custom_audience = 1")
}

func TestExpansionProblems(t *testing.T) {
	off := `{"targeting_relaxation_types":{"lookalike":0,"custom_audience":0},"targeting_automation":{"advantage_audience":0}`
	for raw, want := range map[string]string{
		off + `}`: "",
		off + `,"targeting_optimization":"none"}`: "",
		f46ffbTargeting: "custom_audience = 1",
		`{"targeting_relaxation_types":{"lookalike":1,"custom_audience":0}}`:                                                 "lookalike = 1",
		`{"targeting_relaxation_types":{"lookalike":0,"custom_audience":0},"targeting_automation":{"advantage_audience":1}}`: "advantage_audience ligado",
		off + `,"targeting_optimization":"expansion_all"}`:                                                                   "expansion_all",
		off + `,"expanded_implicit_custom_audiences":[{"id":"1"},{"id":"2"},{"id":"3"},{"id":"4"}]}`:                         "4 públicos implícitos",
	} {
		var s expansionState
		if err := json.Unmarshal([]byte(raw), &s); err != nil {
			t.Fatal(err)
		}
		got := strings.Join(s.problems(), "; ")
		if (want == "" && got != "") || !strings.Contains(got, want) {
			t.Errorf("%s: %q, quer %q", raw, got, want)
		}
	}
}
