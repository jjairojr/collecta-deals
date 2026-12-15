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

	// envelopeMaxWeight é o peso máximo do Mini Envios (300 g).
	envelopeMaxWeight = 0.30
	// boosterThicknessMM: 10 boosters enchem os 4 cm do envelope.
	boosterThicknessMM = 4
)

// Toploader rígido avulso (lote 173). Sem peso no cadastro, a loja usa estes
// valores com folga (CEO, 13/12): se medir diferente, muda só aqui.
const (
	toploaderWeight      = 0.015 // kg por toploader
	toploaderThicknessMM = 2     // espessura por toploader
	// singleThicknessMM: cada carta conta como carta protegida (sleeve e
	// toploader), com folga, para o maço de cartas e toploaders não passar
	// dos 2 cm do envelope das cartas.
	singleThicknessMM = 2
)

// Cartas sozinhas (lote 175, G560 opção B, CEO 13/12): o maço vai no envelope
// em que cabe pela espessura de cada carta. Até 10 cartas no envelope das cartas
// (2 cm); de 11 a 20 no envelope do Mini Envios (4 cm, o mesmo dos boosters),
// com o mesmo peso e o mesmo valor declarado. Acima de 20 fica como antes, no
// envelope das cartas. Os limites saem dos 2 mm por carta: se o Jairo medir a
// carta diferente, muda só singleThicknessMM.
const (
	singlesEnvelopeThicknessMM = 20 // os 2 cm do envelope das cartas
	miniThicknessMM            = 40 // os 4 cm do Mini Envios
	// MaxSinglesFlatEnvelope é quantas cartas cabem no envelope das cartas (10).
	MaxSinglesFlatEnvelope = singlesEnvelopeThicknessMM / singleThicknessMM
	// MaxSinglesMiniEnvelope é quantas cartas cabem no envelope do Mini (20).
	MaxSinglesMiniEnvelope = miniThicknessMM / singleThicknessMM
)

// singlesBox é o envelope das cartas sozinhas e a espessura que ele aceita, em mm.
func singlesBox(singles int) (box, int) {
	if singles > MaxSinglesFlatEnvelope && singles <= MaxSinglesMiniEnvelope {
		return box{boosterEnvelope.width, boosterEnvelope.height, boosterEnvelope.length, singlesEnvelope.weight}, miniThicknessMM
	}
	return singlesEnvelope, singlesEnvelopeThicknessMM
}

// toploaderRe acha o toploader rígido; toploaderPackRe tira o pacote (10, 25 un)
// e o magnético, mais grosso e pesado, que seguem na caixa de acessório como antes.
var (
	toploaderRe     = regexp.MustCompile(`(?i)\btop\s*-?\s*loaders?\b`)
	toploaderPackRe = regexp.MustCompile(`(?i)\b(pacote|pacotes|pack|kit|caixa|box|pasta|album|binder|fichário|magnético|magnetico|magnetic)\b|álbum|\b\d+\s*(un|und|unid|unidades|pcs|pçs|peças)\b`)
)

func looseToploader(name string) bool {
	return toploaderRe.MatchString(name) && !toploaderPackRe.MatchString(name)
}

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
	type line struct {
		i   int
		it  Item
		qty int
	}
	var toploaderLines []line
	toploaders := 0
	toploadersValue := 0.0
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
			if looseToploader(it.Name) {
				toploaderLines = append(toploaderLines, line{i, it, qty})
				toploaders += qty
				toploadersValue += it.UnitBRL * float64(qty)
				continue
			}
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
	// Os toploaders vão inteiros num envelope só, o primeiro em que cabem no peso,
	// na espessura e no valor declarado do Mini Envios: o dos boosters, o das cartas
	// ou um envelope próprio. Se não cabem em nenhum, seguem na caixa de acessório.
	tpWeight := toploaderWeight * float64(toploaders)
	tpThickness := toploaderThicknessMM * toploaders
	tpFits := func(weight float64, thicknessMM, maxThicknessMM int, value float64) bool {
		return weight+tpWeight <= envelopeMaxWeight+1e-9 && thicknessMM+tpThickness <= maxThicknessMM && value+toploadersValue <= MaxEnvelopeInsuranceBRL+1e-9
	}
	tpWith := ""
	if toploaders > 0 {
		boosterEnvWeight := boosterEnvelope.weight + boosterWeight*float64(boosters)
		singlesEnv, singlesMaxMM := singlesBox(singles)
		singlesEnvWeight := singlesEnv.weight + singleWeight*float64(singles)
		switch {
		case envelope && tpFits(boosterEnvWeight, boosterThicknessMM*boosters, boosterEnvelope.height*10, boostersValue):
			tpWith = "boosters"
		// As cartas e os toploaders juntos precisam caber na espessura do envelope
		// das cartas (2 cm até 10 cartas, 4 cm de 11 a 20).
		case singles > 0 && tpFits(singlesEnvWeight, singleThicknessMM*singles, singlesMaxMM, singlesValue):
			tpWith = "singles"
		case tpFits(boosterEnvelope.weight, 0, boosterEnvelope.height*10, 0):
			tpWith = "toploaders"
		default:
			for _, l := range toploaderLines {
				out = append(out, product(fmt.Sprintf("accessory-%d", l.i), accessoryBox, l.it.UnitBRL, l.qty))
			}
		}
	}
	if envelope {
		b := boosterEnvelope
		weight := b.weight + boosterWeight*float64(boosters)
		value := min(boostersValue, MaxEnvelopeInsuranceBRL)
		if tpWith == "boosters" {
			weight += tpWeight
			value = boostersValue + toploadersValue
		}
		b.weight = grams(weight)
		out = append(out, product("boosters", b, value, 1))
	}
	if singles > 0 {
		b, _ := singlesBox(singles)
		b.weight += singleWeight * float64(singles)
		value := singlesValue
		if tpWith == "singles" {
			b.weight = grams(b.weight + tpWeight)
			value += toploadersValue
		}
		out = append(out, product("singles", b, value, 1))
	}
	if tpWith == "toploaders" {
		b := boosterEnvelope
		b.weight = grams(b.weight + tpWeight)
		out = append(out, product("toploaders", b, toploadersValue, 1))
	}
	return out
}

func grams(kg float64) float64 {
	return math.Round(kg*1000) / 1000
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
