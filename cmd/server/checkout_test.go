package main

import (
	"io"
	"path/filepath"
	"testing"

	"opdeals/internal/logx"
)

// Lote 165: a regra dos boosters fica desligada sem FREE_SHIPPING_BOOSTER_QTY, e a
// variável religa a regra sem mudar código.
func TestFreeShippingBoosterQtyFromEnv(t *testing.T) {
	for _, k := range []string{"MP_ACCESS_TOKEN", "MELHORENVIO_TOKEN", "CHECKOUT_FAKE", "FREE_SHIPPING_MIN_BRL"} {
		t.Setenv(k, "")
	}
	build := func(v string) (int, error) {
		t.Setenv("FREE_SHIPPING_BOOSTER_QTY", v)
		c, err := buildCheckout(filepath.Join(t.TempDir(), "orders.json"), "", "", "", logx.New(io.Discard))
		return c.FreeShippingBoosterQty, err
	}
	for v, want := range map[string]int{"": 0, "0": 0, " 3 ": 3} {
		if got, err := build(v); err != nil || got != want {
			t.Fatalf("FREE_SHIPPING_BOOSTER_QTY=%q: %d, %v; devia ser %d", v, got, err, want)
		}
	}
	if _, err := build("três"); err == nil {
		t.Fatal("valor inválido devia dar erro, como o FREE_SHIPPING_MIN_BRL")
	}
}
