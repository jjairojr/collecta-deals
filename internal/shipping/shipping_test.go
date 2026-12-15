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

// melhorEnvioMiniMaxInsurance é o maior valor declarado com que o Melhor Envio
// ainda cota o Mini Envios (guia do Melhor Envio; no ar, R$ 111,80 passa e
// R$ 115,50 não).
const melhorEnvioMiniMaxInsurance = 111.93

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
	if len(one) != 1 || one[0].ID != "boosters" || one[0].Width != 16 || one[0].Height != 4 || one[0].Length != 24 || one[0].Weight != 0.075 || one[0].InsuranceValue != 55.9 || one[0].Quantity != 1 {
		t.Fatalf("1 booster = %+v", one)
	}

	// 2 de um e 1 de outro: 3 no mesmo envelope; o valor declarado para no teto do Mini Envios.
	three := Pack([]Item{
		{Kind: "sealed", Name: "Booster coleção de 30 Anos Japonês", Qty: 2, UnitBRL: 55.9},
		{Kind: "sealed", Name: "Booster One Piece OP18 The Dominance of God", Qty: 1, UnitBRL: 40},
		{Kind: "", Name: "Luffy", Qty: 1, UnitBRL: 10},
	})
	if len(three) != 2 || three[0].ID != "boosters" || three[0].Weight != 0.125 || three[0].InsuranceValue != MaxEnvelopeInsuranceBRL || three[1].ID != "singles" || three[1].InsuranceValue != 10 {
		t.Fatalf("3 boosters = %+v", three)
	}

	// De 1 a 10 boosters: um envelope só, até 300 g e no máximo o teto declarado,
	// no preço do Pix e no do cartão. O teto cabe no limite do Mini Envios no
	// Melhor Envio (R$ 111,93); com R$ 116,70 o Mini sumia a partir de 3 boosters
	// do 30 Anos (lote 169).
	for n := 1; n <= MaxEnvelopeBoosters; n++ {
		for _, unit := range []float64{55.9, 61.49} {
			got := Pack([]Item{{Kind: "sealed", Name: "Booster coleção de 30 Anos Japonês", Qty: n, UnitBRL: unit}})
			if len(got) != 1 || got[0].ID != "boosters" || got[0].Quantity != 1 || got[0].Width != 16 || got[0].Height != 4 || got[0].Length != 24 {
				t.Fatalf("%d boosters a %v = %+v", n, unit, got)
			}
			if got[0].Weight > 0.3 {
				t.Fatalf("%d boosters: envelope passa de 300 g: %v", n, got[0].Weight)
			}
			if got[0].InsuranceValue > melhorEnvioMiniMaxInsurance {
				t.Fatalf("%d boosters a %v: valor declarado %v passa do limite do Mini Envios no Melhor Envio (%v)", n, unit, got[0].InsuranceValue, melhorEnvioMiniMaxInsurance)
			}
			if want := math.Min(unit*float64(n), MaxEnvelopeInsuranceBRL); math.Abs(got[0].InsuranceValue-want) > 1e-9 {
				t.Fatalf("%d boosters a %v: valor declarado %v, quero %v", n, unit, got[0].InsuranceValue, want)
			}
		}
	}
	if ten := Pack([]Item{{Kind: "sealed", Name: "Booster coleção de 30 Anos Japonês", Qty: 10, UnitBRL: 55.9}}); ten[0].Weight != 0.3 {
		t.Fatalf("10 boosters = %+v", ten)
	}

	// Kit de 3 conta como 3 unidades soltas (a loja passa Qty já em unidades).
	kit := Pack([]Item{
		{Kind: "sealed", Name: "Booster coleção de 30 Anos Japonês · Kit 3 un", Qty: 9, UnitBRL: 49.97},
		{Kind: "sealed", Name: "Booster coleção de 30 Anos Japonês", Qty: 1, UnitBRL: 55.9},
	})
	if len(kit) != 1 || kit[0].ID != "boosters" || kit[0].Weight != 0.3 || kit[0].InsuranceValue != MaxEnvelopeInsuranceBRL {
		t.Fatalf("kits + avulso = %+v", kit)
	}

	// 11 boosters: volta à caixa padrão, um por unidade, com o valor cheio.
	eleven := Pack([]Item{{Kind: "sealed", Name: "Booster coleção de 30 Anos Japonês", Qty: 11, UnitBRL: 55.9}})
	if len(eleven) != 1 || eleven[0].ID != "sealed-0" || eleven[0].Width != sealedDefault.width || eleven[0].Quantity != 11 || eleven[0].InsuranceValue != 55.9 {
		t.Fatalf("11 boosters = %+v", eleven)
	}

	// O teto vale só para o envelope: a caixa e as cartas do mesmo pedido seguem com o valor cheio.
	withBox := Pack([]Item{
		{Kind: "sealed", Name: "Booster coleção de 30 Anos Japonês", Qty: 3, UnitBRL: 55.9},
		{Kind: "sealed", Name: "Booster Box Coleção 30 Anos Japonesa", Qty: 1, UnitBRL: 900},
		{Kind: "", Name: "Charizard", Qty: 1, UnitBRL: 300},
	})
	if len(withBox) != 3 || withBox[0].ID != "sealed-1" || withBox[0].InsuranceValue != 900 || withBox[1].ID != "boosters" || withBox[1].InsuranceValue != MaxEnvelopeInsuranceBRL || withBox[2].ID != "singles" || withBox[2].InsuranceValue != 300 {
		t.Fatalf("envelope + caixa + carta = %+v", withBox)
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
		// Resposta do Melhor Envio no ar, 13 e 14/12 (G643).
		{"cep recusado no ar", 422, `{"errors":{"postal_code":["O campo cep_destino está invalido"]},"message":"The given data was invalid."}`, true, true},
		{"cep da loja recusado", 422, `{"errors":{"postal_code":["O campo cep_origem está invalido"]},"message":"The given data was invalid."}`, false, true},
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

// Lote 173 (G556): o toploader avulso vai no envelope do Mini Envios, nunca na
// caixa de acessório de 5 cm e 250 g, enquanto cabe em 300 g, 4 cm e R$ 111,80.
func TestPackToploader(t *testing.T) {
	const name = "Central TopLoader - Rígido: Transparente"
	booster := "Booster coleção de 30 Anos Japonês"
	for _, n := range []string{name, "Toploader 35pt", "Top Loader rígido", "top-loader"} {
		if !looseToploader(n) {
			t.Fatalf("%q devia ser toploader avulso", n)
		}
	}
	for _, n := range []string{"Toploader pacote com 25", "Kit 10 Toploaders", "Toploader Magnético", "Álbum com toploader", "Magnetic Toploader 35pt", "Toploader 25 un", "Pacote de Toploaders", "Deck Box Toploader", "Sleeve Dragon Shield", "Playmat Nami"} {
		if looseToploader(n) {
			t.Fatalf("%q não é toploader avulso", n)
		}
	}
	mini := func(p Product) bool {
		return p.Weight <= 0.3 && p.Width <= 16 && p.Height <= 4 && p.Length <= 24 && p.InsuranceValue <= melhorEnvioMiniMaxInsurance
	}

	// Sozinho: envelope próprio no formato do Mini.
	alone := Pack([]Item{{Kind: "accessory", Name: name, Qty: 1, UnitBRL: 5}})
	if len(alone) != 1 || alone[0].ID != "toploaders" || alone[0].Weight != 0.065 || alone[0].InsuranceValue != 5 || !mini(alone[0]) {
		t.Fatalf("toploader sozinho = %+v", alone)
	}

	// 1 booster + 1 toploader: um envelope só.
	one := Pack([]Item{
		{Kind: "sealed", Name: booster, Qty: 1, UnitBRL: 55.9},
		{Kind: "accessory", Name: name, Qty: 1, UnitBRL: 5},
	})
	if len(one) != 1 || one[0].ID != "boosters" || one[0].Weight != 0.09 || math.Abs(one[0].InsuranceValue-60.9) > 1e-9 || !mini(one[0]) {
		t.Fatalf("booster + toploader = %+v", one)
	}

	// 2 boosters + 1 toploader no cartão: o declarado passaria de R$ 111,80, então
	// o toploader vai separado, no envelope próprio, e o dos boosters fica como hoje.
	two := Pack([]Item{
		{Kind: "sealed", Name: booster, Qty: 2, UnitBRL: 61.49},
		{Kind: "accessory", Name: name, Qty: 1, UnitBRL: 5.5},
	})
	if len(two) != 2 || two[0].ID != "boosters" || two[0].InsuranceValue != MaxEnvelopeInsuranceBRL || two[0].Weight != 0.1 || two[1].ID != "toploaders" || two[1].InsuranceValue != 5.5 || !mini(two[0]) || !mini(two[1]) {
		t.Fatalf("2 boosters + toploader = %+v", two)
	}

	// 10 boosters + 1 toploader: o envelope já tem 300 g; o dos boosters não muda.
	ten := Pack([]Item{
		{Kind: "sealed", Name: booster, Qty: 10, UnitBRL: 55.9},
		{Kind: "accessory", Name: name, Qty: 1, UnitBRL: 5},
	})
	if len(ten) != 2 || ten[0].ID != "boosters" || ten[0].Weight != 0.3 || ten[0].InsuranceValue != MaxEnvelopeInsuranceBRL || ten[1].ID != "toploaders" {
		t.Fatalf("10 boosters + toploader = %+v", ten)
	}

	// Carta + toploader: no envelope das cartas.
	card := Pack([]Item{
		{Kind: "", Name: "Charizard", Qty: 1, UnitBRL: 30},
		{Kind: "accessory", Name: name, Qty: 2, UnitBRL: 5},
	})
	if len(card) != 1 || card[0].ID != "singles" || card[0].Weight != 0.09 || card[0].InsuranceValue != 40 {
		t.Fatalf("carta + toploader = %+v", card)
	}
	// Carta cara: o declarado passaria de R$ 111,80, o toploader vai no envelope próprio.
	rich := Pack([]Item{
		{Kind: "", Name: "Charizard", Qty: 1, UnitBRL: 300},
		{Kind: "accessory", Name: name, Qty: 1, UnitBRL: 5},
	})
	if len(rich) != 2 || rich[0].ID != "singles" || rich[0].InsuranceValue != 300 || rich[1].ID != "toploaders" {
		t.Fatalf("carta cara + toploader = %+v", rich)
	}
	// Maço grosso: 23 cartas + 1 toploader cabem nos 300 g, mas passam dos 2 cm
	// do envelope das cartas (46 + 2 mm); o toploader vai no envelope próprio.
	thick := Pack([]Item{
		{Kind: "", Name: "Comum", Qty: 23, UnitBRL: 1},
		{Kind: "accessory", Name: name, Qty: 1, UnitBRL: 5},
	})
	if len(thick) != 2 || thick[0].ID != "singles" || thick[0].Weight != 0.28 || thick[0].InsuranceValue != 23 || thick[1].ID != "toploaders" || !mini(thick[1]) {
		t.Fatalf("maço grosso de cartas + toploader = %+v", thick)
	}
	// No limite: 9 cartas + 1 toploader = 20 mm, ainda no envelope das cartas.
	edge := Pack([]Item{
		{Kind: "", Name: "Comum", Qty: 9, UnitBRL: 1},
		{Kind: "accessory", Name: name, Qty: 1, UnitBRL: 5},
	})
	if len(edge) != 1 || edge[0].ID != "singles" || edge[0].InsuranceValue != 14 {
		t.Fatalf("9 cartas + toploader = %+v", edge)
	}

	// Muitos toploaders: até 16 cabem em 300 g; 17 voltam à caixa de acessório, como hoje.
	if got := Pack([]Item{{Kind: "accessory", Name: name, Qty: 16, UnitBRL: 5}}); len(got) != 1 || got[0].ID != "toploaders" || !mini(got[0]) {
		t.Fatalf("16 toploaders = %+v", got)
	}
	if got := Pack([]Item{{Kind: "accessory", Name: name, Qty: 17, UnitBRL: 5}}); len(got) != 1 || got[0].ID != "accessory-0" || got[0] != product("accessory-0", accessoryBox, 5, 17) {
		t.Fatalf("17 toploaders = %+v", got)
	}

	// Pacote de toploader, sleeve, deck box e playmat ficam como hoje.
	for _, n := range []string{"Toploader pacote com 25", "Sleeve Dragon Shield", "Deck Box Ultra Pro"} {
		got := Pack([]Item{
			{Kind: "sealed", Name: booster, Qty: 1, UnitBRL: 55.9},
			{Kind: "accessory", Name: n, Qty: 1, UnitBRL: 30},
		})
		if len(got) != 2 || got[0] != product("accessory-1", accessoryBox, 30, 1) || got[1].ID != "boosters" || got[1].Weight != 0.075 {
			t.Fatalf("%s = %+v", n, got)
		}
	}
	if got := Pack([]Item{{Kind: "accessory", Name: "Playmat Nami", Qty: 1, UnitBRL: 120}}); len(got) != 1 || got[0] != product("accessory-0", playmatTube, 120, 1) {
		t.Fatalf("playmat = %+v", got)
	}
}

// Lote 175 (G560, opção B): até 10 cartas no envelope das cartas (2 cm); de 11 a
// 20 no envelope do Mini (16×4×24), com o mesmo peso e valor declarado; acima de
// 20 fica como antes.
func TestPackSinglesEnvelope(t *testing.T) {
	if MaxSinglesFlatEnvelope != 10 || MaxSinglesMiniEnvelope != 20 {
		t.Fatalf("limites = %d/%d, esperado 10/20", MaxSinglesFlatEnvelope, MaxSinglesMiniEnvelope)
	}
	if singlesEnvelope.length*10 != singlesEnvelopeThicknessMM || boosterEnvelope.height*10 != miniThicknessMM {
		t.Fatalf("espessuras fora das caixas: %+v %+v", singlesEnvelope, boosterEnvelope)
	}
	flat := func(p Product) bool { return p.Width == 11 && p.Height == 16 && p.Length == 2 }
	mini := func(p Product) bool { return p.Width == 16 && p.Height == 4 && p.Length == 24 }
	for _, c := range []struct {
		n    int
		mini bool
	}{{1, false}, {10, false}, {11, true}, {15, true}, {20, true}, {21, false}, {40, false}} {
		got := Pack([]Item{{Kind: "single", Name: "Comum", Qty: c.n, UnitBRL: 2}})
		if len(got) != 1 || got[0].ID != "singles" || got[0].Quantity != 1 {
			t.Fatalf("%d cartas = %+v", c.n, got)
		}
		p := got[0]
		if want := 0.05 + 0.01*float64(c.n); math.Abs(p.Weight-want) > 1e-9 || p.InsuranceValue != 2*float64(c.n) {
			t.Fatalf("%d cartas: peso %v valor %v, esperado %v e %v", c.n, p.Weight, p.InsuranceValue, want, 2*float64(c.n))
		}
		if c.mini && !mini(p) || !c.mini && !flat(p) {
			t.Fatalf("%d cartas no envelope errado: %+v", c.n, p)
		}
	}
	// 11 cartas + 1 toploader: 24 mm cabem nos 4 cm, um envelope só.
	name := "Central TopLoader - Rígido: Transparente"
	got := Pack([]Item{
		{Kind: "single", Name: "Comum", Qty: 11, UnitBRL: 1},
		{Kind: "accessory", Name: name, Qty: 1, UnitBRL: 5},
	})
	if len(got) != 1 || got[0].ID != "singles" || !mini(got[0]) || got[0].InsuranceValue != 16 || got[0].Weight != 0.175 {
		t.Fatalf("11 cartas + toploader = %+v", got)
	}
	// 20 cartas + 1 toploader: 42 mm passam dos 4 cm, o toploader vai no envelope próprio.
	got = Pack([]Item{
		{Kind: "single", Name: "Comum", Qty: 20, UnitBRL: 1},
		{Kind: "accessory", Name: name, Qty: 1, UnitBRL: 5},
	})
	if len(got) != 2 || got[0].ID != "singles" || !mini(got[0]) || got[0].InsuranceValue != 20 || got[1].ID != "toploaders" {
		t.Fatalf("20 cartas + toploader = %+v", got)
	}
}
