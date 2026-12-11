package shipping

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"math"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestPack(t *testing.T) {
	got := Pack([]Item{
		{Kind: "", Name: "Luffy", Qty: 2, UnitBRL: 50},
		{Kind: "", Name: "Zoro", Qty: 1, UnitBRL: 20},
		{Kind: "sealed", Name: "(ING) Booster Box - OP12", Qty: 2, UnitBRL: 800},
		{Kind: "sealed", Name: "Deck Inicial ST-21", Qty: 1, UnitBRL: 90},
		{Kind: "accessory", Name: "Playmat Nami", Qty: 1, UnitBRL: 120},
	})
	if len(got) != 4 {
		t.Fatalf("products = %+v", got)
	}
	if got[0].ID != "sealed-2" || got[0].Weight != 0.9 || got[0].Quantity != 2 || got[0].InsuranceValue != 800 {
		t.Fatalf("booster box = %+v", got[0])
	}
	if got[1].ID != "sealed-3" || got[1].Length != 4 {
		t.Fatalf("deck = %+v", got[1])
	}
	if got[2].ID != "accessory-4" || got[2].Height != 36 {
		t.Fatalf("playmat = %+v", got[2])
	}
	env := got[3]
	if env.ID != "singles" || env.Quantity != 1 || env.InsuranceValue != 120 || math.Abs(env.Weight-0.08) > 1e-9 {
		t.Fatalf("singles envelope = %+v", env)
	}
}

func TestPackNoSingles(t *testing.T) {
	got := Pack([]Item{{Kind: "sealed", Name: "Mystery", Qty: 1, UnitBRL: 10}})
	if len(got) != 1 || got[0].Width != sealedDefault.width {
		t.Fatalf("products = %+v", got)
	}
}

func TestPackLooseBoosters(t *testing.T) {
	for _, n := range []string{"Booster coleção de 30 Anos Japonês", "Booster One Piece OP18 The Dominance of God", "Booster coleção de 30 Anos Japonês · Kit 3 un"} {
		if !looseBooster(n) {
			t.Fatalf("%q devia ser booster solto", n)
		}
	}
	for _, n := range []string{"Booster Box Coleção 30 Anos Japonesa", "(CHN) Caixa de Booster - GEM Pack Vol.7", "(PT-BR) Combo de Pacotes de Booster - Megaevolução 6", "Booster Bundle Destined Rivals", "Storm Emeralda Booster Box (JAP)", "Strong Pack Saikyo Jump"} {
		if looseBooster(n) {
			t.Fatalf("%q não é booster solto", n)
		}
	}

	one := Pack([]Item{{Kind: "sealed", Name: "Booster coleção de 30 Anos Japonês", Qty: 1, UnitBRL: 55.9}})
	if len(one) != 1 || one[0].ID != "boosters" || one[0].Width != 16 || one[0].Height != 4 || one[0].Length != 24 || math.Abs(one[0].Weight-0.14) > 1e-9 || one[0].InsuranceValue != 55.9 || one[0].Quantity != 1 {
		t.Fatalf("1 booster = %+v", one)
	}

	// 2 de um e 1 de outro: 3 no mesmo envelope, dentro dos 300 g.
	three := Pack([]Item{
		{Kind: "sealed", Name: "Booster coleção de 30 Anos Japonês", Qty: 2, UnitBRL: 55.9},
		{Kind: "sealed", Name: "Booster One Piece OP18 The Dominance of God", Qty: 1, UnitBRL: 40},
		{Kind: "", Name: "Luffy", Qty: 1, UnitBRL: 10},
	})
	if len(three) != 2 || three[0].ID != "boosters" || math.Abs(three[0].Weight-0.22) > 1e-9 || math.Abs(three[0].InsuranceValue-151.8) > 1e-9 || three[1].ID != "singles" {
		t.Fatalf("3 boosters = %+v", three)
	}
	if three[0].Weight > 0.3 {
		t.Fatalf("envelope passa de 300 g: %v", three[0].Weight)
	}

	// 4 boosters: volta à caixa padrão, um por unidade, como antes.
	four := Pack([]Item{{Kind: "sealed", Name: "Booster coleção de 30 Anos Japonês", Qty: 4, UnitBRL: 55.9}})
	if len(four) != 1 || four[0].ID != "sealed-0" || four[0].Width != sealedDefault.width || four[0].Quantity != 4 {
		t.Fatalf("4 boosters = %+v", four)
	}

	// Booster box no carrinho não entra no envelope.
	mixed := Pack([]Item{
		{Kind: "sealed", Name: "Booster coleção de 30 Anos Japonês", Qty: 1, UnitBRL: 55.9},
		{Kind: "sealed", Name: "Booster Box Coleção 30 Anos Japonesa", Qty: 1, UnitBRL: 900},
	})
	if len(mixed) != 2 || mixed[0].ID != "sealed-1" || mixed[1].ID != "boosters" {
		t.Fatalf("misto = %+v", mixed)
	}
}

func TestParseServices(t *testing.T) {
	raw := `[
	 {"id":1,"name":"PAC","price":"21.50","custom_price":"19.90","delivery_time":8,"company":{"name":"Correios"}},
	 {"id":2,"name":"SEDEX","price":"35.10","custom_price":"35.10","delivery_time":3,"company":{"name":"Correios"}},
	 {"id":17,"name":"Mini Envios","price":"12.00","delivery_time":9,"company":{"name":"Correios"}},
	 {"id":3,"name":".Package","error":"Dimensões excedem o limite","company":{"name":"Jadlog"}}
	]`
	var rows []calculateResponse
	if err := json.Unmarshal([]byte(raw), &rows); err != nil {
		t.Fatal(err)
	}
	got := parseServices(rows)
	if len(got) != 3 {
		t.Fatalf("services = %+v", got)
	}
	if got[0].ID != 17 || got[0].PriceBRL != 12 || got[1].ID != 1 || got[1].PriceBRL != 19.9 || got[2].ID != 2 {
		t.Fatalf("order/prices = %+v", got)
	}
	if got[1].Company != "Correios" || got[1].DeliveryDays != 8 {
		t.Fatalf("pac = %+v", got[1])
	}
}

func TestQuoteTellsCarrierFailureFromBadCEP(t *testing.T) {
	for _, tc := range []struct {
		name   string
		status int
		body   string
		cep    bool
		fails  bool
	}{
		{"não entrega no cep", 200, `[{"id":1,"name":"PAC","error":"Serviço indisponível para o trecho."}]`, false, false},
		{"cep recusado", 422, `{"message":"inválido","errors":{"to.postal_code":["inválido"]}}`, true, true},
		{"outra recusa", 422, `{"errors":{"products":["inválido"]}}`, false, true},
		{"chave vencida", 401, `{"message":"Unauthenticated."}`, false, true},
		{"fora do ar", 503, `<html>`, false, true},
		{"resposta ilegível", 200, `<html>`, false, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tc.status)
				_, _ = io.WriteString(w, tc.body)
			}))
			defer srv.Close()
			got, err := NewMelhorEnvio(srv.URL, "t", "loja@example.com").Quote(context.Background(), "74000000", "00000000", nil)
			if len(got) != 0 || (err != nil) != tc.fails || errors.Is(err, ErrCEP) != tc.cep {
				t.Fatalf("got %v, err %v", got, err)
			}
		})
	}
}
