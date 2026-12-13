package shipping

import (
	"fmt"
	"math"
	"regexp"
)

type Item struct {
	Kind    string
	Name    string
	Qty     int
	UnitBRL float64
}

type box struct {
	width, height, length int
	weight                float64
}

var (
	singlesEnvelope = box{11, 16, 2, 0.05}
	singleWeight    = 0.01
	sealedDefault   = box{15, 20, 10, 0.5}
	accessoryBox    = box{11, 16, 5, 0.25}
	playmatTube     = box{8, 36, 8, 0.35}

	// boosterEnvelope é o envelope de 1 a 10 boosters soltos, como a loja envia:
	// dentro do Mini Envios dos Correios (até 300 g e 24×16×4 cm; largura 16,
	// altura 4, comprimento 24). O peso é o envelope mais cada booster, e com
	// 10 boosters fica em 0,30 kg.
	boosterEnvelope = box{16, 4, 24, 0.05}
	boosterWeight   = 0.025
)

const (
	// MaxEnvelopeBoosters é quantos boosters soltos cabem no envelope; acima disso
	// cada um volta a ser cotado na caixa padrão de selado.
	MaxEnvelopeBoosters = 10
	// MaxEnvelopeInsuranceBRL é o maior valor declarado que o Mini Envios aceita
	// no Melhor Envio. O envelope de boosters declara no máximo isso, no Pix e no
	// cartão (Jairo, 12/12); os outros pacotes seguem com o valor cheio.
	// Os R$ 116,70 da tabela dos Correios não passam no Melhor Envio, que corta
	// o Mini Envios em R$ 111,93 (guia do Melhor Envio). No ar, em 13/12, R$ 111,80
	// teve Mini Envios e R$ 115,50 não (lote 169): fica o valor provado.
	MaxEnvelopeInsuranceBRL = 111.80
)

// looseBooster é o booster avulso (um pacote), não caixa, bundle, display,
// combo ou caixa com vários pacotes; o kit da loja (" · Kit N un") é booster solto contado por unidade.
var (
	looseBoosterRe = regexp.MustCompile(`(?i)\bbooster\b`)
	notLooseRe     = regexp.MustCompile(`(?i)\b(box|caixa|bundle|display|combo|set|double|elite|etb|pacotes)\b`)
)

func looseBooster(name string) bool {
	return looseBoosterRe.MatchString(name) && !notLooseRe.MatchString(name)
}

var sealedBoxes = []struct {
	re  *regexp.Regexp
	box box
}{
	{regexp.MustCompile(`(?i)elite trainer box|\betb\b`), box{14, 21, 9, 0.7}},
	{regexp.MustCompile(`(?i)booster bundle`), box{12, 17, 6, 0.4}},
	{regexp.MustCompile(`(?i)caixa de booster|booster box|box display`), box{12, 16, 9, 0.9}},
	{regexp.MustCompile(`(?i)blister`), box{11, 16, 3, 0.1}},
	{regexp.MustCompile(`(?i)\bdeck\b`), box{11, 16, 4, 0.2}},
}

var playmatRe = regexp.MustCompile(`(?i)playmat`)

func Pack(items []Item) []Product {
	out := make([]Product, 0, len(items)+1)
	singles := 0
	singlesValue := 0.0
	boosters := 0
	for _, it := range items {
		if it.Kind == "sealed" && looseBooster(it.Name) {
			boosters += max(it.Qty, 1)
		}
	}
	envelope := boosters > 0 && boosters <= MaxEnvelopeBoosters
	boostersValue := 0.0
	for i, it := range items {
		qty := it.Qty
		if qty <= 0 {
			qty = 1
		}
		switch it.Kind {
		case "sealed":
			if envelope && looseBooster(it.Name) {
				boostersValue += it.UnitBRL * float64(qty)
				continue
			}
			b := sealedBox(it.Name)
			out = append(out, product(fmt.Sprintf("sealed-%d", i), b, it.UnitBRL, qty))
		case "accessory":
			b := accessoryBox
			if playmatRe.MatchString(it.Name) {
				b = playmatTube
			}
			out = append(out, product(fmt.Sprintf("accessory-%d", i), b, it.UnitBRL, qty))
		default:
			singles += qty
			singlesValue += it.UnitBRL * float64(qty)
		}
	}
	if envelope {
		b := boosterEnvelope
		b.weight = math.Round((b.weight+boosterWeight*float64(boosters))*1000) / 1000
		out = append(out, product("boosters", b, min(boostersValue, MaxEnvelopeInsuranceBRL), 1))
	}
	if singles > 0 {
		b := singlesEnvelope
		b.weight += singleWeight * float64(singles)
		out = append(out, product("singles", b, singlesValue, 1))
	}
	return out
}

func sealedBox(name string) box {
	for _, c := range sealedBoxes {
		if c.re.MatchString(name) {
			return c.box
		}
	}
	return sealedDefault
}

func product(id string, b box, insurance float64, qty int) Product {
	return Product{
		ID:             id,
		Width:          b.width,
		Height:         b.height,
		Length:         b.length,
		Weight:         b.weight,
		InsuranceValue: insurance,
		Quantity:       qty,
	}
}
