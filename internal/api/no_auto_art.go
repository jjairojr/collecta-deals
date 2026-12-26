package api

import "strings"

// noAutoArtSKUs are cards whose automatic art shows the wrong variant: the
// TCGplayer product (by productID) or the Liga listing is another print than the
// one in stock. CEO Collecta, 14/12/2026 17h18: they stay without a photo on the
// site until the Cadastro saves the right one on the card (Trade.ImageURL),
// and the -backfill-liga-photos sheet never gives them one.
var noAutoArtSKUs = map[string]bool{
	// "Foil JP" in stock, the art found is the western print.
	"single|pokemon|hisuian goodra|gg21|foil jp|nm": true,
	"single|pokemon|heracross|194|foil jp|nm":       true,
	"single|pokemon|paldean wooper|221|foil jp|nm":  true,
	"single|pokemon|aegislash|210|foil jp|nm":       true,
	"single|pokemon|jynx|062|foil jp|nm":            true,
	"single|pokemon|druddigon|tg09|foil jp|nm":      true,
	// Alternate Art JP in stock; productID 712626 is the English art with "SAMPLE".
	"single|onepiece|lead performers (alternate art)|op17-061-aa|alternate art jp|nm": true,
	// Master Ball pattern in stock, the art found is the regular print.
	"single|pokemon|applin (master ball pattern) (#009/131)|009|master ball|nm":   true,
	"single|pokemon|slowking (master ball pattern) (#019/131)|019|master ball|nm": true,
}

// NoAutoArt reports a card that must never get automatic art (see noAutoArtSKUs).
func NoAutoArt(sku string) bool {
	return noAutoArtSKUs[strings.Join(strings.Fields(strings.ToLower(sku)), " ")]
}
