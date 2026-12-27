package api

import (
	"slices"
	"testing"
	"time"

	"opdeals/internal/orders"
	"opdeals/internal/trades"
)

// G1055 Q2: o Pix aberto só volta se o desconto caiu nas mesmas linhas. Aqui o
// carrinho é o mesmo e o número de linhas com desconto também (1), mas a novidade
// trocou: o Luffy venceu e o Usopp chegou. O total mudou, então o Pix velho não
// serve. Só dado inventado, com o gateway falso. A janela de 48 h não muda.

func g1055PixBody(promoSKUs []string, lines ...map[string]any) map[string]any {
	b := novidadesBody(promoSKUs, lines...)
	b["paymentMethod"] = "pix"
	b["deviceId"] = "armor.device"
	return b
}

func TestG1055PixNotReusedWhenNovidadeSwapsWithSameCount(t *testing.T) {
	f := novidadesServer(t, false)
	gw := &pixGatewayFake{fakeGateway: f.gw}
	f.s.Checkout.Gateway = gw
	f.s.Checkout.PixInSite = true

	lines := []map[string]any{line(luffySKU, 1, 10000, 0), line(usoppSKU, 1, 3000, 0)}
	first := createCardOrder(t, f, g1055PixBody([]string{luffySKU}, lines...))
	if o := f.order(t, first.ID); o.Promo == nil || !slices.Equal(o.Promo.SKUs, []string{luffySKU}) || o.Totals.DiscountBRL != 5 {
		t.Fatalf("1º pedido: promo %+v, totais %+v", o.Promo, o.Totals)
	}

	// O Luffy deixa de ser novidade: entra um lote antigo dele, entregue há 10 dias.
	ago := time.Now().Add(-10 * 24 * time.Hour)
	if err := f.store.Append([]trades.Trade{{
		ID: "Luffy-g1055-antigo", Number: "OP01-001", Name: "Luffy", Set: "OP01", Qty: 1, BuyBRL: 10,
		AskBRL: 100, CardBRL: 110, Status: "sold", Delivered: true, DeliveredAt: ago, CreatedAt: ago, UpdatedAt: ago,
	}}); err != nil {
		t.Fatal(err)
	}
	// O Usopp chega agora: 1ª entrega, vira novidade.
	all, err := f.store.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, x := range all {
		if x.Name == "Usopp" {
			if _, err := f.store.Update(x.ID, func(t *trades.Trade) { t.Delivered, t.DeliveredAt = true, time.Now() }); err != nil {
				t.Fatal(err)
			}
		}
	}
	if _, out := f.promoCheck(t, "COMUNIDADE5", luffySKU, usoppSKU); !slices.Equal(out.EligibleSKUs, []string{usoppSKU}) {
		t.Fatalf("a novidade não trocou: %+v", out)
	}

	next := createCardOrder(t, f, g1055PixBody([]string{usoppSKU}, lines...))
	if next.ID == first.ID {
		t.Fatal("a novidade trocou de linha, e o cliente recebeu o Pix antigo com o desconto do Luffy")
	}
	o := f.order(t, next.ID)
	// 5% só do Usopp (R$ 30,00) = R$ 1,50.
	if o.Promo == nil || !slices.Equal(o.Promo.SKUs, []string{usoppSKU}) || o.Totals.DiscountBRL != 1.5 {
		t.Fatalf("pedido novo: promo %+v, totais %+v", o.Promo, o.Totals)
	}
	if len(gw.inputs) != 2 || gw.inputs[1].AmountBRL != o.Totals.TotalBRL {
		t.Fatalf("Pix criados = %d", len(gw.inputs))
	}
	if old := f.order(t, first.ID); old.Status != orders.StatusCancelled {
		t.Fatalf("o Pix antigo segue aberto: %s", old.Status)
	}
}
