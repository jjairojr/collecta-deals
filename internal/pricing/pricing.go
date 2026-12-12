// Package pricing holds the store's card-price rule, shared by the checkout, the
// kits and the storefront API so every place charges and shows the same value.
package pricing

import "math"

// CardMarkupPercent is how much more the card (installments) costs than Pix, at
// least. Jairo, 12/12/2026: "15% a mais no cartão tá mt caro, vamos abaixar pra
// 10%, arrume isso em todos os produtos"; card ≥ Pix × 1,10. Before, from
// 27/11/2026, it was 15% ("em vez de 10% coloca 15% a mais").
const CardMarkupPercent = 10

// CardFloor is the lowest card price allowed for a Pix price, in reais: Pix ×
// 1,10 rounded DOWN to the cent (R$ 303,39 → R$ 333,72; R$ 8.300,00 → R$
// 9.130,00), the same rule the card prices are saved with, so a saved price is
// never 1 cent below its floor. Computed in whole cents, not by float noise.
func CardFloor(pix float64) float64 {
	if pix <= 0 {
		return 0
	}
	pixCents := int64(math.Round(pix * 100))
	return float64(pixCents*(100+CardMarkupPercent)/100) / 100
}

// Card is the card price actually charged: the registered card price when it is
// already at least the floor, otherwise the floor. An empty (0) registered card
// price means "not set" and falls to the floor too. Since every stock unit gets
// this floor, the cheapest card price is never below Pix × 1,10 of the cheapest
// Pix price.
func Card(pix, registered float64) float64 {
	return math.Max(registered, CardFloor(pix))
}

// minPixShare is the lowest Pix price, as a share of the registered card price,
// that still looks like a real price. The normal share is 1/1,10 (91%).
const minPixShare = 0.5

// Incoherent reports a Pix price so far below the registered card price that one
// of the two must be wrong: on 01/12/2026 a PSA 10 slab (card R$ 3.565) was
// saved with the raw card's Pix price (R$ 429,99). Such a unit is not sold until
// someone fixes it. No registered card price means nothing to compare with.
func Incoherent(pix, registeredCard float64) bool {
	return registeredCard > 0 && pix < registeredCard*minPixShare
}
