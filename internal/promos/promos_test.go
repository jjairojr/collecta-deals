package promos

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestSeedWhenFileMissing(t *testing.T) {
	st := NewStore(filepath.Join(t.TempDir(), "promos.json"))
	p, err := st.Get("bemvindo")
	if err != nil {
		t.Fatal(err)
	}
	if p.Kind != KindPercent || p.PercentBps != 500 || !p.FirstOrderOnly || !p.Active {
		t.Fatalf("seed = %+v", p)
	}
}

func TestDiscountPercentAndFixedCapped(t *testing.T) {
	if got := DiscountCents(50066, Promo{Kind: KindPercent, PercentBps: 500}); got != 2503 {
		t.Fatalf("percent = %d", got)
	}
	if got := DiscountCents(10000, Promo{Kind: KindFixed, ValueCents: 2500}); got != 2500 {
		t.Fatalf("fixed = %d", got)
	}
	if got := DiscountCents(1000, Promo{Kind: KindFixed, ValueCents: 2500}); got != 1000 {
		t.Fatalf("fixed capped = %d", got)
	}
}

func TestAddValidatesAndRejectsDuplicates(t *testing.T) {
	st := NewStore(filepath.Join(t.TempDir(), "promos.json"))
	if _, err := st.Add(Promo{Code: "natal 10", Kind: KindPercent, PercentBps: 1000, Active: true}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("space in code: %v", err)
	}
	if _, err := st.Add(Promo{Code: "X10", Kind: KindFixed, Active: true}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("fixed without value: %v", err)
	}
	if _, err := st.Add(Promo{Code: "X10", Kind: KindPercent, PercentBps: 1000, ValidFrom: "2026-12-10", ValidUntil: "2026-12-01"}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("until before from: %v", err)
	}
	p, err := st.Add(Promo{Code: " natal10 ", Kind: KindPercent, PercentBps: 1000, Active: true})
	if err != nil || p.Code != "NATAL10" {
		t.Fatalf("add = %+v %v", p, err)
	}
	if _, err := st.Add(Promo{Code: "NATAL10", Kind: KindPercent, PercentBps: 500}); !errors.Is(err, ErrDuplicate) {
		t.Fatalf("duplicate: %v", err)
	}
	all, err := st.List()
	if err != nil || len(all) != 2 {
		t.Fatalf("list = %+v %v", all, err)
	}
}

func TestNovidadeWindow(t *testing.T) {
	now := time.Date(2026, 12, 14, 13, 0, 0, 0, time.UTC)
	p := Promo{Code: "COMUNIDADE5", Kind: KindPercent, PercentBps: 500, NovidadesHoras: 48}
	cases := []struct {
		name string
		age  time.Duration
		want bool
	}{
		{"agora", 0, true},
		{"47h59", 47*time.Hour + 59*time.Minute, true},
		{"48h menos 1s", 48*time.Hour - time.Second, true},
		{"48h exatas", 48 * time.Hour, false},
		{"48h01", 48*time.Hour + time.Minute, false},
	}
	for _, c := range cases {
		if got := p.Novidade(now.Add(-c.age), now); got != c.want {
			t.Errorf("%s: novidade = %v, want %v", c.name, got, c.want)
		}
	}
	if p.Novidade(time.Time{}, now) {
		t.Fatal("sem data de cadastro não é novidade")
	}
	whole := Promo{Code: "BEMVINDO", Kind: KindPercent, PercentBps: 500}
	if !whole.Novidade(time.Time{}, now) || !whole.Novidade(now.Add(-1000*time.Hour), now) {
		t.Fatal("cupom sem novidadesHoras vale para a loja toda")
	}
}

func TestNovidadesHorasValidation(t *testing.T) {
	base := Promo{Code: "COMUNIDADE5", Kind: KindPercent, PercentBps: 500}
	for _, h := range []int{0, 1, 48, MaxNovidadesHoras} {
		p := base
		p.NovidadesHoras = h
		if err := Validate(p); err != nil {
			t.Fatalf("%d horas: %v", h, err)
		}
	}
	for _, h := range []int{-1, MaxNovidadesHoras + 1} {
		p := base
		p.NovidadesHoras = h
		if Validate(p) == nil {
			t.Fatalf("%d horas deveria ser recusado", h)
		}
	}
}

// Um arquivo de cupons de antes do lote 177, sem novidadesHoras, continua lido e
// vale para a loja toda. Gravado de novo, o campo zerado não aparece no arquivo.
func TestOldPromosFileWithoutNovidades(t *testing.T) {
	path := filepath.Join(t.TempDir(), "promos.json")
	old := `[{"code":"BEMVINDO","kind":"percent","percentBps":500,"firstOrderOnly":true,"active":true,"createdAt":"2026-11-01T10:00:00Z","updatedAt":"2026-11-01T10:00:00Z"}]`
	if err := os.WriteFile(path, []byte(old), 0o644); err != nil {
		t.Fatal(err)
	}
	st := NewStore(path)
	p, err := st.Get("BEMVINDO")
	if err != nil {
		t.Fatal(err)
	}
	if p.NovidadesHoras != 0 || p.PercentBps != 500 || !p.FirstOrderOnly {
		t.Fatalf("old promo = %+v", p)
	}
	if _, err := st.Update("BEMVINDO", func(p *Promo) { p.Notes = "x" }); err != nil {
		t.Fatal(err)
	}
	body, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(body), "novidadesHoras") {
		t.Fatalf("campo zerado não deve ir ao arquivo: %s", body)
	}
}
