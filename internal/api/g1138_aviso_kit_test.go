package api

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"opdeals/internal/kits"
	"opdeals/internal/logx"
)

// G1138: o aviso do kit com preço incoerente (G1133) sai uma vez por kit e par
// de preços. Mudou o Pix ou o cartão, sai de novo; voltou a um par já avisado,
// não repete. Kit fora da venda ou sem Pix não avisa. Dado inventado.

func g1138Server(t *testing.T, k kits.Kit) (*checkoutFixture, kits.Kit, *bytes.Buffer) {
	t.Helper()
	f := checkoutServer(t)
	f.s.Kits = kits.NewStore(filepath.Join(t.TempDir(), "kits.json"))
	buf := &bytes.Buffer{}
	f.s.Checkout.Log = logx.New(buf)
	k, err := f.s.Kits.Add(k)
	if err != nil {
		t.Fatal(err)
	}
	return f, k, buf
}

// g1138RawKit grava o kit direto no arquivo, sem a validação do cadastro, como
// um registro antigo ou editado à mão.
func g1138RawKit(t *testing.T, k kits.Kit) (*checkoutFixture, kits.Kit, *bytes.Buffer) {
	t.Helper()
	f := checkoutServer(t)
	path := filepath.Join(t.TempDir(), "kits.json")
	k.ID = "kit-inventado"
	body, err := json.Marshal([]kits.Kit{k})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, body, 0o644); err != nil {
		t.Fatal(err)
	}
	f.s.Kits = kits.NewStore(path)
	buf := &bytes.Buffer{}
	f.s.Checkout.Log = logx.New(buf)
	return f, k, buf
}

func g1138Warnings(buf *bytes.Buffer, sku string) []string {
	var out []string
	for _, line := range strings.Split(buf.String(), "\n") {
		if strings.Contains(line, "PRECO fora da venda: "+sku+" ") {
			out = append(out, line)
		}
	}
	return out
}

func TestG1138KitWarningRepeatsWhenPriceChanges(t *testing.T) {
	f, k, buf := g1138Server(t, kits.Kit{BaseSKU: teachSKU, Units: 2, AskBRL: 100, CardBRL: 6000, Listed: true})
	steps := []struct {
		name      string
		pix, card float64
		want      []string
	}{
		{"primeiro preço", 100, 6000, []string{"(Pix R$ 100.00, cartão R$ 6000.00)"}},
		{"Pix muda", 90, 6000, []string{"(Pix R$ 100.00, cartão R$ 6000.00)", "(Pix R$ 90.00, cartão R$ 6000.00)"}},
		{"cartão muda", 90, 5000, []string{"(Pix R$ 100.00, cartão R$ 6000.00)", "(Pix R$ 90.00, cartão R$ 6000.00)", "(Pix R$ 90.00, cartão R$ 5000.00)"}},
		{"volta ao primeiro", 100, 6000, []string{"(Pix R$ 100.00, cartão R$ 6000.00)", "(Pix R$ 90.00, cartão R$ 6000.00)", "(Pix R$ 90.00, cartão R$ 5000.00)"}},
	}
	for _, st := range steps {
		if _, err := f.s.Kits.Update(k.ID, func(x *kits.Kit) { x.AskBRL, x.CardBRL = st.pix, st.card }); err != nil {
			t.Fatal(err)
		}
		for i := 0; i < 3; i++ {
			if _, ok := f.kitsOnSale(t)[k.SKU()]; ok {
				t.Fatalf("%s: kit incoerente no site", st.name)
			}
		}
		got := g1138Warnings(buf, k.SKU())
		if len(got) != len(st.want) {
			t.Fatalf("%s: %d avisos, quer %d:\n%s", st.name, len(got), len(st.want), buf.String())
		}
		for i, w := range st.want {
			if !strings.Contains(got[i], w) {
				t.Fatalf("%s: aviso %d = %q, quer %q", st.name, i, got[i], w)
			}
		}
	}
}

func TestG1138KitOffSaleOrWithoutPixDoesNotWarn(t *testing.T) {
	for _, tc := range []struct {
		name string
		kit  kits.Kit
	}{
		{"fora da venda", kits.Kit{BaseSKU: teachSKU, Units: 2, AskBRL: 100, CardBRL: 6000, Listed: false}},
		{"sem Pix", kits.Kit{BaseSKU: teachSKU, Units: 2, AskBRL: 0, CardBRL: 6000, Listed: true}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f, k, buf := g1138RawKit(t, tc.kit)
			if all, err := f.s.Kits.List(); err != nil || len(all) != 1 || all[0] != k {
				t.Fatalf("kit gravado = %+v, %v", all, err)
			}
			if _, ok := f.kitsOnSale(t)[k.SKU()]; ok {
				t.Fatal("kit no site")
			}
			if got := g1138Warnings(buf, k.SKU()); len(got) != 0 {
				t.Fatalf("avisos = %q", got)
			}
		})
	}
}
