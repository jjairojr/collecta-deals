package adtestq

import (
	"errors"
	"testing"
	"time"
)

// Campanha consolidada (Jairo, 10/12/2026): uma semana de verba por teste, até o
// teto da semana, com os criativos somados até 20 ativos.

func consolidated(week string, budget int64, creatives int) Test {
	t := Test{Objective: "vendas", Audience: "aberto", Event: "checkout", Link: "https://www.collectatcg.com.br/selado/pokemon",
		BudgetCents: budget, Days: 7, Note: "semana da consolidada", Consolidated: true, Week: week}
	for i := 0; i < creatives; i++ {
		t.Creatives = append(t.Creatives, Creative{Path: "/tmp/x.png", SHA256: string(rune('a' + i)), Kind: "imagem", Text: "texto", Hook: "gancho"})
	}
	return t
}

func TestConsolidatedValid(t *testing.T) {
	if !Valid(consolidated("2026-12-14", MaxConsolidatedBudgetCents, 1)) {
		t.Fatal("semana com R$ 900 e 1 criativo devia valer")
	}
	bad := map[string]Test{
		"acima do teto":    consolidated("2026-12-14", MaxConsolidatedBudgetCents+100, 2),
		"não é segunda":    consolidated("2026-12-15", 60000, 2),
		"sem criativo":     consolidated("2026-12-14", 60000, 0),
		"seguidores":       func() Test { x := consolidated("2026-12-14", 60000, 2); x.Objective = "seguidores"; return x }(),
		"comum com R$ 400": func() Test { x := consolidated("", 40000, 2); x.Consolidated = false; return x }(),
		"comum com semana": func() Test { x := consolidated("2026-12-14", 20000, 2); x.Consolidated = false; return x }(),
	}
	for name, x := range bad {
		if Valid(x) {
			t.Errorf("%s: valeu", name)
		}
	}
}

// Cada semana da consolidada conta só no teto da semana dela: a semana que vem
// não come a sobra desta, e o gasto de uma semana não volta na seguinte.
func TestConsolidatedCountsOnlyInItsWeek(t *testing.T) {
	now := time.Date(2026, 12, 10, 12, 0, 0, 0, saoPaulo) // quinta
	s := newStore(t, &now)
	this, err := s.Add(consolidated("2026-12-07", 60000, 2))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Add(consolidated("2026-12-07", 40000, 2)); !errors.Is(err, ErrOverBudget) {
		t.Fatalf("passou do teto desta semana: %v", err)
	}
	if _, err := s.Add(consolidated("2026-12-14", 90000+100, 1)); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("acima do teto da semana: %v", err)
	}
	if _, err := s.Add(consolidated("2026-12-14", 50000, 1)); err != nil {
		t.Fatalf("a semana que vem tem o teto inteiro: %v", err)
	}
	if _, err := s.Add(consolidated("2026-12-14", 3000, 1)); !errors.Is(err, ErrDuplicateWeek) {
		t.Fatalf("segunda verba para a mesma semana: %v", err)
	}
	if left, _ := s.AvailableInWeek("2026-12-07"); left != 30000 {
		t.Fatalf("sobra desta semana = %d", left)
	}
	if left, _ := s.AvailableInWeek("2026-12-14"); left != 40000 {
		t.Fatalf("sobra da semana que vem = %d", left)
	}
	// A semana termina gastando R$ 412,50: na semana seguinte ela não conta.
	if _, err := s.Decide(this.ID, this.Token, true); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Started(this.ID, Meta{CampaignID: "c", AdSetID: "s", Ads: []MetaAd{{ID: "a1", Creative: 0}, {ID: "a2", Creative: 1}}}, WeekEnd("2026-12-07")); err != nil {
		t.Fatal(err)
	}
	spent := int64(41250)
	if _, err := s.FinishedSpent(this.ID, "R$ 412.50 gastos de R$ 600,00", &spent); err != nil {
		t.Fatal(err)
	}
	if left, _ := s.Available(); left != 90000-41250 {
		t.Fatalf("esta semana, com o gasto real = %d", left)
	}
	now = time.Date(2026, 12, 14, 9, 0, 0, 0, saoPaulo)
	if left, _ := s.Available(); left != 40000 {
		t.Fatalf("semana nova = %d (só a verba dela, R$ 500)", left)
	}
}

// A semana que continua o conjunto leva os anúncios ativos da anterior (depois
// dos criativos dela), deixa os criativos novos esperando subir e aceita até 20
// anúncios ativos.
func TestConsolidatedCarriesAndGrowsTo20(t *testing.T) {
	now := time.Date(2026, 12, 13, 23, 10, 0, 0, saoPaulo)
	s := newStore(t, &now)
	next, err := s.Add(consolidated("2026-12-14", 60000, 1))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Decide(next.ID, next.Token, true); err != nil {
		t.Fatal(err)
	}
	carried := []Creative{
		{Path: "/tmp/v.png", SHA256: "v1", Kind: "imagem", Text: "t", Hook: "veio 1", CarriedFrom: "anterior"},
		{Path: "/tmp/w.png", SHA256: "v2", Kind: "imagem", Text: "t", Hook: "veio 2", CarriedFrom: "anterior"},
	}
	meta := Meta{CampaignID: "c", AdSetID: "s", ContinuesFrom: "anterior", BaseSpentCents: 28000, Ads: []MetaAd{{ID: "a1", Creative: 1}, {ID: "a2", Creative: 2}}}
	got, err := s.StartedCarrying(next.ID, meta, WeekEnd("2026-12-14"), carried)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Creatives) != 3 || got.Creatives[2].CarriedFrom != "anterior" || got.Creatives[0].AddedAt.IsZero() || len(Pending(got)) != 1 || Pending(got)[0] != 0 {
		t.Fatalf("depois de continuar = %+v", got.Creatives)
	}
	// Um teste comum não pode receber anúncios levados.
	plain := sample(10000)
	plain.Days = 4
	p, _ := s.Add(plain)
	_, _ = s.Decide(p.ID, p.Token, true)
	if _, err := s.StartedCarrying(p.ID, meta, now.Add(96*time.Hour), carried); !errors.Is(err, ErrWrongStatus) {
		t.Fatalf("teste comum levou anúncios: %v", err)
	}
	// Até 20 ativos (contando os que esperam subir): 3 agora, cabem mais 17.
	for i := 0; i < 17; i++ {
		c := Creative{Path: "/tmp/n.png", SHA256: "n" + string(rune('a'+i)), Kind: "imagem", Text: "t", Hook: "novo", Review: "Revisão af84d1b1 APROVADO"}
		if _, err := s.AddCreative(next.ID, c); err != nil {
			t.Fatalf("criativo %d: %v", i+4, err)
		}
	}
	c := Creative{Path: "/tmp/n.png", SHA256: "passou", Kind: "imagem", Text: "t", Hook: "novo", Review: "Revisão af84d1b1 APROVADO"}
	if _, err := s.AddCreative(next.ID, c); !errors.Is(err, ErrTooManyAdsConsolidated) {
		t.Fatalf("21º ativo: %v", err)
	}
}
