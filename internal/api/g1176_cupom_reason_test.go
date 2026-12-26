package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"reflect"
	"testing"

	"opdeals/internal/collecta"
	"opdeals/internal/promos"
)

// G1176: na recusa de cupom, o servidor manda o rótulo da medição (reason) igual,
// letra por letra, ao texto de antes, e o texto novo da tela (message). Os textos
// de antes ficam escritos aqui por extenso, e não pelas constantes: se alguém
// mudar um rótulo, ou trocar reason por message, este teste cai.

func g1176Reply(t *testing.T, f *checkoutFixture, path string, body any) (int, map[string]any) {
	t.Helper()
	rec := f.do(t, http.MethodPost, path, body, storefrontHeaders())
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("%s: %d %s", path, rec.Code, rec.Body.String())
	}
	return rec.Code, out
}

func g1176Want(reason, message string) map[string]any {
	return map[string]any{"error": "coupon_invalid", "reason": reason, "message": message}
}

func g1176Check(t *testing.T, name string, code int, got map[string]any, wantCode int, want map[string]any) {
	t.Helper()
	if code != wantCode || !reflect.DeepEqual(got, want) {
		t.Errorf("%s:\n status %d (quer %d)\n veio  %v\n quer  %v", name, code, wantCode, got, want)
	}
}

func g1176AddPromo(t *testing.T, f *checkoutFixture, p promos.Promo) {
	t.Helper()
	if _, err := f.s.Checkout.Promos.Add(p); err != nil {
		t.Fatal(err)
	}
}

func checkBody(code string) map[string]string {
	return map[string]string{"code": code, "collectaUserId": "u1"}
}

// Ao tocar APLICAR (POST /api/promos/check).
func TestG1176CupomAoAplicar(t *testing.T) {
	f := checkoutServer(t)
	g1176AddPromo(t, f, promos.Promo{Code: "DESLIGADO", Kind: promos.KindPercent, PercentBps: 500})
	g1176AddPromo(t, f, promos.Promo{Code: "FUTURO", Kind: promos.KindPercent, PercentBps: 500, ValidFrom: "2999-01-01", Active: true})
	g1176AddPromo(t, f, promos.Promo{Code: "VENCIDO", Kind: promos.KindPercent, PercentBps: 500, ValidUntil: "2020-01-01", Active: true})
	g1176AddPromo(t, f, promos.Promo{Code: "UMAVEZ", Kind: promos.KindPercent, PercentBps: 500, MaxUses: 1, Active: true})

	// BEMVINDO (só 1ª compra) e UMAVEZ (1 uso) ficam gastos com 2 pedidos pagos de u1.
	f.markPaid(t, f.createPromoOrder(t, promoBody(1, 25000, "BEMVINDO")).ID)
	f.markPaid(t, f.createPromoOrder(t, promoBody(1, 25000, "UMAVEZ")).ID)

	cases := []struct {
		name, code string
		want       map[string]any
	}{
		{"T1 não existe", "NADA", g1176Want("Cupom não encontrado", "Não achamos esse cupom. Confira o código e digite de novo.")},
		{"T2 só 1ª compra", "BEMVINDO", g1176Want("Esse cupom vale só na primeira compra", "Esse cupom vale só na primeira compra. Siga sem ele ou use outro.")},
		{"T4 desligado", "DESLIGADO", g1176Want("Esse cupom não está ativo", "Esse cupom não está valendo agora. Siga sem ele ou use outro.")},
		{"T5 ainda não começou", "FUTURO", g1176Want("Esse cupom ainda não começou a valer", "Esse cupom ainda não começou a valer. Siga sem ele ou use outro.")},
		{"T6 venceu", "VENCIDO", g1176Want("Esse cupom expirou", "Esse cupom já venceu. Siga sem ele ou use outro.")},
		{"T7 esgotou", "UMAVEZ", g1176Want("Esse cupom esgotou", "Esse cupom já acabou. Siga sem ele ou use outro.")},
	}
	for _, c := range cases {
		code, got := g1176Reply(t, f, "/api/promos/check", checkBody(c.code))
		g1176Check(t, c.name, code, got, http.StatusConflict, c.want)
	}

	// T9 ao aplicar: cupom de novidades, carrinho sem novidade.
	n := novidadesServer(t, false)
	body := map[string]any{"code": "COMUNIDADE5", "collectaUserId": "u1", "lines": []map[string]any{{"sku": zoroSKU}, {"sku": namiSKU}}}
	code, got := g1176Reply(t, n, "/api/promos/check", body)
	g1176Check(t, "T9 só novidades", code, got, http.StatusConflict, g1176Want(
		"Esse cupom vale só para as novidades, e o carrinho não tem nenhuma",
		"Esse cupom vale só para as novidades, e o carrinho não tem nenhuma. Siga sem ele ou adicione uma novidade."))
}

// Ao tocar PAGAR ou GERAR PIX (POST /api/orders).
func TestG1176CupomAoPagar(t *testing.T) {
	t.Run("T1 não existe", func(t *testing.T) {
		f := checkoutServer(t)
		code, got := g1176Reply(t, f, "/api/orders", promoBody(1, 25000, "NADA"))
		g1176Check(t, t.Name(), code, got, http.StatusConflict, g1176Want("Cupom não encontrado", "Não achamos esse cupom. Confira o código e digite de novo."))
	})
	t.Run("T3 junto com indicação", func(t *testing.T) {
		f, _ := couponServer(t)
		b := promoBody(1, 25000, "BEMVINDO")
		b["couponIds"] = []string{"c1"}
		code, got := g1176Reply(t, f, "/api/orders", b)
		g1176Check(t, t.Name(), code, got, http.StatusConflict, g1176Want("Esse cupom não acumula com cupons de indicação", "Esse cupom não junta com cupom de indicação. Use só um dos dois."))
	})
	t.Run("T6 venceu", func(t *testing.T) {
		f := checkoutServer(t)
		g1176AddPromo(t, f, promos.Promo{Code: "VENCIDO", Kind: promos.KindPercent, PercentBps: 500, ValidUntil: "2020-01-01", Active: true})
		code, got := g1176Reply(t, f, "/api/orders", promoBody(1, 25000, "VENCIDO"))
		g1176Check(t, t.Name(), code, got, http.StatusConflict, g1176Want("Esse cupom expirou", "Esse cupom já venceu. Siga sem ele ou use outro."))
	})
	t.Run("T8 abaixo do mínimo", func(t *testing.T) {
		f := checkoutServer(t)
		g1176AddPromo(t, f, promos.Promo{Code: "MIL", Kind: promos.KindPercent, PercentBps: 500, MinItemsCents: 100000, Active: true})
		code, got := g1176Reply(t, f, "/api/orders", promoBody(1, 25000, "MIL"))
		g1176Check(t, t.Name(), code, got, http.StatusConflict, g1176Want(
			"Esse cupom vale para pedidos a partir de R$ 1000,00",
			"Esse cupom vale a partir de R$ 1000,00 em produtos. Adicione itens ou siga sem ele."))
	})
	t.Run("T9 só novidades", func(t *testing.T) {
		f := novidadesServer(t, false)
		code, got := g1176Reply(t, f, "/api/orders", novidadesBody([]string{}, line(zoroSKU, 1, 20000, 0), line(namiSKU, 1, 5000, 0)))
		g1176Check(t, t.Name(), code, got, http.StatusConflict, g1176Want(
			"Esse cupom vale só para as novidades, e o carrinho não tem nenhuma",
			"Esse cupom vale só para as novidades, e o carrinho não tem nenhuma. Siga sem ele ou adicione uma novidade."))
	})
	t.Run("T10 serviço de cupons desligado", func(t *testing.T) {
		f := checkoutServer(t)
		code, got := g1176Reply(t, f, "/api/orders", couponBody(1, 25000, "c1"))
		g1176Check(t, t.Name(), code, got, http.StatusConflict, g1176Want(
			"cupons indisponíveis no momento",
			"Não conseguimos usar seus cupons agora. Nada foi cobrado. Tente de novo em instantes ou siga sem eles."))
	})
	t.Run("T11 desconto cobre o pedido", func(t *testing.T) {
		f, fc := couponServer(t)
		fc.value = 25000
		code, got := g1176Reply(t, f, "/api/orders", couponBody(1, 25000, "c1"))
		g1176Check(t, t.Name(), code, got, http.StatusConflict, g1176Want(
			"o desconto não pode cobrir o pedido inteiro",
			"O desconto dos cupons cobre o pedido inteiro, e o site não fecha pedido de R$ 0. Nada foi cobrado. Use menos cupons ou adicione itens."))
	})
}

// O que não muda: o 502 é um código que o site traduz (ORDER_ERRORS), e o T12 é o
// texto do serviço de contas (outro repositório), repassado como já era.
func TestG1176CupomSemMudanca(t *testing.T) {
	t.Run("502 cupons indisponíveis", func(t *testing.T) {
		f, fc := couponServer(t)
		fc.reserveErr = errors.New("dial tcp: timeout")
		code, got := g1176Reply(t, f, "/api/orders", couponBody(1, 25000, "c1"))
		g1176Check(t, t.Name(), code, got, http.StatusBadGateway, map[string]any{"error": "cupons indisponíveis no momento"})
	})
	t.Run("T12 recusa do serviço de contas", func(t *testing.T) {
		f, fc := couponServer(t)
		fc.reserveErr = &collecta.APIError{Status: http.StatusNotFound, Message: "texto do serviço"}
		code, got := g1176Reply(t, f, "/api/orders", couponBody(1, 25000, "c1"))
		g1176Check(t, t.Name(), code, got, http.StatusConflict, map[string]any{"error": "coupon_invalid", "message": "texto do serviço"})
	})
}
