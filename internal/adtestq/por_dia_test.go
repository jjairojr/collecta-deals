package adtestq

import (
	"errors"
	"testing"
	"time"
)

// Caso de 13/12/2026 (domingo): sobram R$ 252,70 na semana de 07/12 e a semana de
// 14/12 já tem a consolidada de R$ 210. O Lote A, R$ 450 em 3 dias (13, 14 e
// 15/12), põe R$ 150 nesta semana e R$ 300 na próxima: cabe nas duas.
func TestPlainTestSpreadsOverItsWeeks(t *testing.T) {
	now := time.Date(2026, 12, 13, 12, 0, 0, 0, saoPaulo)
	s := newStore(t, &now)
	if _, err := s.Add(consolidated("2026-12-07", 64730, 2)); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Add(consolidated("2026-12-14", 21000, 2)); err != nil {
		t.Fatal(err)
	}
	if left, _ := s.Available(); left != 25270 {
		t.Fatalf("sobra desta semana = %d, quer R$ 252,70", left)
	}
	loteA := sample(45000)
	loteA.Days = 3
	if got := WeekShares(45000, now, 3); len(got) != 2 || got[0] != (WeekShare{"2026-12-07", 15000}) || got[1] != (WeekShare{"2026-12-14", 30000}) {
		t.Fatalf("partes = %+v", got)
	}
	a, err := s.Add(loteA)
	if err != nil {
		t.Fatalf("R$ 450 de 13 a 15/12 devia caber (R$ 150 aqui, R$ 300 na próxima): %v", err)
	}
	if left, _ := s.AvailableInWeek("2026-12-07"); left != 25270-15000 {
		t.Fatalf("sobra desta semana = %d, quer R$ 102,70", left)
	}
	if left, _ := s.AvailableInWeek("2026-12-14"); left != 90000-21000-30000 {
		t.Fatalf("sobra da semana que vem = %d, quer R$ 390", left)
	}
	// Outro igual não cabe: precisaria de R$ 150 nesta semana e só há R$ 102,70.
	if _, err := s.Add(loteA); !errors.Is(err, ErrOverBudget) {
		t.Fatalf("passou do teto desta semana: %v", err)
	}
	// Na segunda, no ar desde domingo: conta R$ 300 na semana nova (14 e 15/12).
	if _, err := s.Decide(a.ID, a.Token, true); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Started(a.ID, Meta{CampaignID: "c", AdSetID: "s", Ads: []MetaAd{{ID: "a1", Creative: 0}}}, now.Add(72*time.Hour)); err != nil {
		t.Fatal(err)
	}
	now = time.Date(2026, 12, 14, 9, 0, 0, 0, saoPaulo)
	if left, _ := s.Available(); left != 90000-21000-30000 {
		t.Fatalf("segunda, com o teste no ar = %d, quer R$ 390", left)
	}
	// Terminado na terça com R$ 240 gastos em 13, 14 e 15/12: R$ 160 nesta semana.
	spent := int64(24000)
	now = time.Date(2026, 12, 15, 22, 0, 0, 0, saoPaulo)
	if _, err := s.FinishedSpent(a.ID, "R$ 240.00 gastos de R$ 450,00", &spent); err != nil {
		t.Fatal(err)
	}
	if left, _ := s.Available(); left != 90000-21000-16000 {
		t.Fatalf("terminado = %d, quer R$ 530", left)
	}
}

// A próxima semana cheia também recusa, mesmo cabendo nesta.
func TestPlainTestRefusedWhenNextWeekIsFull(t *testing.T) {
	now := time.Date(2026, 12, 13, 12, 0, 0, 0, saoPaulo)
	s := newStore(t, &now)
	if _, err := s.Add(consolidated("2026-12-14", 70000, 2)); err != nil {
		t.Fatal(err)
	}
	x := sample(45000)
	x.Days = 3
	if _, err := s.Add(x); !errors.Is(err, ErrOverBudget) {
		t.Fatalf("R$ 300 na semana de 14/12 com só R$ 200 de sobra: %v", err)
	}
	x.BudgetCents = 30000 // R$ 100 nesta semana e R$ 200 na próxima: cabe
	if _, err := s.Add(x); err != nil {
		t.Fatalf("R$ 300 em 3 dias devia caber: %v", err)
	}
}

func TestWeekSharesRemainderGoesFirst(t *testing.T) {
	from := time.Date(2026, 12, 9, 10, 0, 0, 0, saoPaulo) // quarta
	got := WeekShares(10000, from, 3)
	if len(got) != 1 || got[0].Cents != 10000 {
		t.Fatalf("3 dias na mesma semana = %+v", got)
	}
	got = WeekShares(10000, time.Date(2026, 12, 12, 23, 30, 0, 0, saoPaulo), 3) // sábado
	if len(got) != 2 || got[0].Cents != 6667 || got[1].Cents != 3333 {
		t.Fatalf("sábado = %+v", got)
	}
}
