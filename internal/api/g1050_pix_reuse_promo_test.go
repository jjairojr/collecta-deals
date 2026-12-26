package api

import (
	"slices"
	"testing"
	"time"

	"opdeals/internal/orders"
	"opdeals/internal/promos"
	"opdeals/internal/trades"
)

// G1050: o Pix aberto só é reaproveitado com a mesma novidade, no mesmo código e
// nas mesmas linhas com desconto. Se algo disso mudou, o total mudou, e o cliente
// não pode receber o Pix antigo. Só dado inventado, com o gateway falso.

func novidadesPixServer(t *testing.T) (*checkoutFixture, *pixGatewayFake) {
	t.Helper()
	f := novidadesServer(t, false)
	gw := &pixGatewayFake{fakeGateway: f.gw}
	f.s.Checkout.Gateway = gw
	f.s.Checkout.PixInSite = true
	return f, gw
}

func novidadesPixBody(code string, promoSKUs []string, lines ...map[string]any) map[string]any {
	b := novidadesBody(promoSKUs, lines...)
	b["paymentMethod"] = "pix"
	b["deviceId"] = "armor.device"
	if code == "" {
		delete(b, "promoCode")
	} else {
		b["promoCode"] = code
	}
	return b
}

// ageLuffy faz o Luffy deixar de ser novidade: entra um lote antigo dele, já vendido,
// entregue há 10 dias (o mesmo caso da reposição do Nami). A primeira entrega passa a
// ser de 10 dias atrás, fora da janela de 48 h. A janela não muda.
func ageLuffy(t *testing.T, f *checkoutFixture) {
	t.Helper()
	ago := time.Now().Add(-10 * 24 * time.Hour)
	if err := f.store.Append([]trades.Trade{{
		ID: "Luffy-sold-antigo", Number: "OP01-001", Name: "Luffy", Set: "OP01", Qty: 1, BuyBRL: 10,
		AskBRL: 100, CardBRL: 110, Status: "sold", Delivered: true, DeliveredAt: ago, CreatedAt: ago, UpdatedAt: ago,
	}}); err != nil {
		t.Fatal(err)
	}
	if _, out := f.promoCheck(t, "COMUNIDADE5", teachSKU, luffySKU); !slices.Equal(out.EligibleSKUs, []string{teachSKU}) {
		t.Fatalf("o Luffy segue novidade: %+v", out)
	}
}

func TestG1050PixNotReusedWhenNovidadeLinesChanged(t *testing.T) {
	f, gw := novidadesPixServer(t)
	lines := []map[string]any{line(teachSKU, 1, 25000, 0), line(luffySKU, 1, 10000, 0)}
	first := createCardOrder(t, f, novidadesPixBody("COMUNIDADE5", []string{teachSKU, luffySKU}, lines...))
	// Controle: nada mudou, o Pix aberto volta.
	if again := createCardOrder(t, f, novidadesPixBody("COMUNIDADE5", []string{teachSKU, luffySKU}, lines...)); again.ID != first.ID {
		t.Fatalf("o mesmo carrinho com a mesma novidade criou outro Pix: %s e %s", first.ID, again.ID)
	}
	if len(gw.inputs) != 1 {
		t.Fatalf("Pix criados = %d", len(gw.inputs))
	}

	ageLuffy(t, f)
	next := createCardOrder(t, f, novidadesPixBody("COMUNIDADE5", []string{teachSKU}, lines...))
	if next.ID == first.ID {
		t.Fatal("o Luffy deixou de ser novidade, e o cliente recebeu o Pix antigo com o desconto dele")
	}
	o := f.order(t, next.ID)
	// 5% só do Teach (R$ 250,00) = R$ 12,50.
	if o.Promo == nil || !slices.Equal(o.Promo.SKUs, []string{teachSKU}) || o.Totals.DiscountBRL != 12.5 {
		t.Fatalf("pedido novo: promo %+v, totais %+v", o.Promo, o.Totals)
	}
	if len(gw.inputs) != 2 || gw.inputs[1].AmountBRL != o.Totals.TotalBRL {
		t.Fatalf("Pix criados = %d", len(gw.inputs))
	}
	if old := f.order(t, first.ID); old.Status != orders.StatusCancelled {
		t.Fatalf("o Pix antigo segue aberto: %s", old.Status)
	}
}

func TestG1050PixNotReusedWithAnotherPromoCode(t *testing.T) {
	f, gw := novidadesPixServer(t)
	if _, err := f.s.Checkout.Promos.Add(promos.Promo{Code: "NOVIDADE10", Kind: promos.KindPercent, PercentBps: 1000, NovidadesHoras: 48, Active: true}); err != nil {
		t.Fatal(err)
	}
	lines := []map[string]any{line(teachSKU, 1, 25000, 0)}
	first := createCardOrder(t, f, novidadesPixBody("COMUNIDADE5", []string{teachSKU}, lines...))

	// O código chega como o cliente digitou: com espaço e minúsculo é o mesmo cupom.
	if again := createCardOrder(t, f, novidadesPixBody("  comunidade5 ", []string{teachSKU}, lines...)); again.ID != first.ID {
		t.Fatalf("o mesmo cupom escrito de outro jeito criou outro Pix: %s e %s", first.ID, again.ID)
	}

	other := createCardOrder(t, f, novidadesPixBody("NOVIDADE10", []string{teachSKU}, lines...))
	if other.ID == first.ID {
		t.Fatal("outro cupom, mesmas linhas: o cliente recebeu o Pix do cupom antigo")
	}
	o := f.order(t, other.ID)
	// 10% do Teach (R$ 250,00) = R$ 25,00.
	if o.Promo == nil || o.Promo.Code != "NOVIDADE10" || o.Totals.DiscountBRL != 25 {
		t.Fatalf("pedido novo: promo %+v, totais %+v", o.Promo, o.Totals)
	}
	if len(gw.inputs) != 2 || gw.inputs[1].AmountBRL != o.Totals.TotalBRL {
		t.Fatalf("Pix criados = %d", len(gw.inputs))
	}
}

func TestG1050PixNotReusedWhenPromoAddedOrRemoved(t *testing.T) {
	f, gw := novidadesPixServer(t)
	lines := []map[string]any{line(teachSKU, 1, 25000, 0)}
	plain := createCardOrder(t, f, novidadesPixBody("", nil, lines...))
	if p := f.order(t, plain.ID).Promo; p != nil {
		t.Fatalf("pedido sem cupom com promo: %+v", p)
	}

	withPromo := createCardOrder(t, f, novidadesPixBody("COMUNIDADE5", []string{teachSKU}, lines...))
	if withPromo.ID == plain.ID {
		t.Fatal("o cupom entrou depois, e o cliente recebeu o Pix sem desconto")
	}
	if o := f.order(t, withPromo.ID); o.Promo == nil || o.Totals.DiscountBRL != 12.5 {
		t.Fatalf("pedido com cupom: promo %+v, totais %+v", o.Promo, o.Totals)
	}

	without := createCardOrder(t, f, novidadesPixBody("", nil, lines...))
	if without.ID == withPromo.ID {
		t.Fatal("o cupom saiu, e o cliente recebeu o Pix com desconto")
	}
	if o := f.order(t, without.ID); o.Promo != nil || o.Totals.DiscountBRL != 0 {
		t.Fatalf("pedido sem cupom: promo %+v, totais %+v", o.Promo, o.Totals)
	}
	if len(gw.inputs) != 3 {
		t.Fatalf("Pix criados = %d", len(gw.inputs))
	}
}

// Cupom da loja toda (sem janela de novidade): o site não manda linhas com desconto.
// O Pix sem cupom não serve para quem entrou com o cupom, e o contrário também.
func TestG1050PixWholeStorePromo(t *testing.T) {
	f, gw := novidadesPixServer(t)
	lines := []map[string]any{line(teachSKU, 1, 25000, 0)}
	plain := createCardOrder(t, f, novidadesPixBody("", nil, lines...))
	withPromo := createCardOrder(t, f, novidadesPixBody("BEMVINDO", nil, lines...))
	if withPromo.ID == plain.ID {
		t.Fatal("o cupom da loja toda entrou depois, e o cliente recebeu o Pix sem desconto")
	}
	o := f.order(t, withPromo.ID)
	if o.Promo == nil || o.Promo.Code != "BEMVINDO" || o.Totals.DiscountBRL <= 0 {
		t.Fatalf("pedido com cupom: promo %+v, totais %+v", o.Promo, o.Totals)
	}
	// Controle: o mesmo cupom de novo devolve o Pix aberto.
	if again := createCardOrder(t, f, novidadesPixBody("BEMVINDO", nil, lines...)); again.ID != withPromo.ID {
		t.Fatalf("o mesmo cupom da loja toda criou outro Pix: %s e %s", withPromo.ID, again.ID)
	}
	if len(gw.inputs) != 2 {
		t.Fatalf("Pix criados = %d", len(gw.inputs))
	}
}
