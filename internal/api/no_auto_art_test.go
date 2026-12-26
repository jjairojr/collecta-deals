package api

import (
	"testing"

	"opdeals/internal/trades"
)

func leadPerformers() trades.Trade {
	return trades.Trade{Set: "OP17", Number: "OP17-061-AA", Name: "Lead Performers (Alternate Art)", Variant: "Alternate Art JP", Condition: "NM", Qty: 1}
}

// The TCGplayer match for Lead Performers OP17-061-AA is the English art with
// "SAMPLE" (productID 712626): the site must show the placeholder, not ask /img.
func TestPublicItemNoAutoArtDropsProductID(t *testing.T) {
	lookup := func(number, name, set string) (float64, string, bool) {
		return 1, "https://www.tcgplayer.com/product/712626/x", true
	}
	it := publicItem(leadPerformers(), "onepiece", "One Piece", 1, 0, lookup)
	if !it.NoArt || it.ProductID != 0 || it.ImageURL != "" {
		t.Fatalf("Lead Performers: noArt=%v productID=%d imageURL=%q, want placeholder", it.NoArt, it.ProductID, it.ImageURL)
	}

	// The right photo saved by the Cadastro still wins.
	withPhoto := leadPerformers()
	withPhoto.ImageURL = "https://repositorio.sbrauble.com/arquivos/up/x.jpg"
	it = publicItem(withPhoto, "onepiece", "One Piece", 1, 0, lookup)
	if it.NoArt || it.ImageURL != withPhoto.ImageURL {
		t.Fatalf("with Cadastro photo: noArt=%v imageURL=%q", it.NoArt, it.ImageURL)
	}

	// Any other card keeps its productID.
	other := leadPerformers()
	other.Variant = "Alternate Art"
	it = publicItem(other, "onepiece", "One Piece", 1, 0, lookup)
	if it.NoArt || it.ProductID != 712626 {
		t.Fatalf("other variant: noArt=%v productID=%d, want 712626", it.NoArt, it.ProductID)
	}
}

func TestNoAutoArtListsTheNineCards(t *testing.T) {
	if len(noAutoArtSKUs) != 9 {
		t.Fatalf("list has %d cards, want the 9 of 14/12", len(noAutoArtSKUs))
	}
	if !NoAutoArt("  SINGLE|pokemon|Jynx|062|Foil JP|NM ") {
		t.Fatal("NoAutoArt must ignore case and spaces")
	}
	if NoAutoArt("single|pokemon|jynx|062|foil|nm") {
		t.Fatal("another variant of Jynx must not be blocked")
	}
}
