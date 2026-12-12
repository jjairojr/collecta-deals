package pricing

import "testing"

func TestCard(t *testing.T) {
	cases := []struct{ pix, registered, want float64 }{
		{8300, 0, 9130},          // Charizard PSA 10 sem cardBRL: Pix × 1,10
		{8300, 9000, 9130},       // cadastrado com +8%: sobe para +10%
		{8300, 9545, 9545},       // cadastrado com +15% (antes de 12/12): mantém
		{289.9, 309.9, 318.89},   // Display Sylveon: sobe para o piso (318,89, para baixo)
		{600, 640, 660},          // Gem Pack: +6,7% sobe para +10%
		{303.39, 0, 333.72},      // 333,729 vira 333,72, para baixo no centavo
		{303.39, 333.72, 333.72}, // gravado com a mesma regra: igual ao piso, sem 1 centavo a mais
		{55.90, 0, 61.49},        // Booster 30 Anos JP na ação de Natal
		{74.90, 0, 82.39},        // Booster 30 Anos JP no preço do painel
		{250, 0, 275},
		{3.47, 0, 3.81},
		{0, 0, 0},
	}
	for _, c := range cases {
		if got := Card(c.pix, c.registered); got != c.want {
			t.Errorf("Card(%v, %v) = %v, want %v", c.pix, c.registered, got, c.want)
		}
	}
}

// O piso nunca passa de Pix × 1,10 nem fica 1 centavo abaixo do que se grava
// com a regra "para baixo no centavo", em todos os preços de R$ 0,01 a R$ 2.000.
func TestCardFloorRoundsDown(t *testing.T) {
	for cents := int64(1); cents <= 200000; cents++ {
		pix := float64(cents) / 100
		want := float64(cents*110/100) / 100
		if got := CardFloor(pix); got != want {
			t.Fatalf("CardFloor(%.2f) = %v, want %v", pix, got, want)
		}
	}
}

func TestIncoherent(t *testing.T) {
	cases := []struct {
		name            string
		pix, registered float64
		want            bool
	}{
		{"slab com o Pix da carta crua", 429.99, 3565, true},
		{"slab certa", 3100, 3565, false},
		{"sem cartão cadastrado", 24.99, 0, false},
		{"cartão desatualizado depois de baixar o Pix", 150, 247.25, false},
		{"centavos", 0.10, 0.12, false},
		{"exatamente metade", 50, 100, false},
		{"um centavo abaixo da metade", 49.99, 100, true},
		{"cartão abaixo do Pix", 100, 90, false},
	}
	for _, c := range cases {
		if got := Incoherent(c.pix, c.registered); got != c.want {
			t.Errorf("%s: Incoherent(%v, %v) = %v", c.name, c.pix, c.registered, got)
		}
	}
}
