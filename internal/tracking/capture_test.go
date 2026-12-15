package tracking

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"opdeals/internal/model"
)

const ligaOP = "https://www.ligaonepiece.com.br/?view=cards/card&ed=OP-18&num="

func listing(set, number string, low float64) model.BrazilListing {
	return model.BrazilListing{SetCode: set, Number: number, Name: number, LowBRL: low, AvgBRL: low, URL: ligaOP + number}
}

// G592: a card of a newly tracked set is priced as before, and a stocked card
// at R$ 0,39 keeps only its page address, for the photo. No price below the
// R$ 1 minimum is stored and no card's price changes.
func TestSplitListingsG592(t *testing.T) {
	st := NewStore(t.TempDir(), nil)
	c := &Capturer{store: st, minCardBRL: 1}
	listings := []model.BrazilListing{
		listing("OP-18", "OP18-029", 5.50), // new set, above the minimum
		listing("OP-18", "OP18-001", 0.39), // in stock, below the minimum
		listing("OP-18", "OP18-002", 0.39), // not in stock, below the minimum
		listing("OP-18", "OP18-050", 3.20), // in stock, above the minimum
		listing("OP-09", "OP09-001", 0.39), // in stock, set not wanted now
	}
	wanted := map[string]bool{"OP-18": true}
	stock := map[string]bool{"OP18-001": true, "OP18-050": true, "OP09-001": true}

	bySet, toDetail, photos := c.splitListings(listings, wanted, stock)

	// Priced cards: the same as without stock, with the same prices.
	_, plainDetail, plainPhotos := c.splitListings(listings, wanted, nil)
	if len(plainPhotos) != 0 {
		t.Fatalf("no stock, photos = %v", plainPhotos)
	}
	if len(toDetail) != len(plainDetail) {
		t.Fatalf("stock changed the priced cards: %v vs %v", toDetail, plainDetail)
	}
	got := map[string]float64{}
	for i, l := range toDetail {
		if l != plainDetail[i] {
			t.Errorf("priced card changed: %+v vs %+v", l, plainDetail[i])
		}
		got[l.Number] = l.LowBRL
	}
	want := map[string]float64{"OP18-029": 5.50, "OP18-050": 3.20}
	if len(got) != len(want) || got["OP18-029"] != 5.50 || got["OP18-050"] != 3.20 {
		t.Fatalf("priced cards = %v, want %v", got, want)
	}
	if len(bySet["OP-18"]) != 2 {
		t.Fatalf("bySet[OP-18] = %v", bySet["OP-18"])
	}
	for _, l := range toDetail {
		if l.LowBRL < 1 {
			t.Errorf("price below R$ 1 went to capture: %+v", l)
		}
	}

	// Photo: only the stocked card below the minimum, only its address.
	if len(photos) != 1 || len(photos["OP-18"]) != 1 || photos["OP-18"]["OP18-001"] != ligaOP+"OP18-001" {
		t.Fatalf("photos = %v", photos)
	}

	if err := st.SavePhotoPages("OP-18", photos["OP-18"]); err != nil {
		t.Fatal(err)
	}
	if u, ok := st.PhotoPageURL("OP-18", "op18-001"); !ok || u != ligaOP+"OP18-001" {
		t.Errorf("PhotoPageURL = %q %v", u, ok)
	}
	if _, ok := st.PhotoPageURL("OP-18", "OP18-002"); ok {
		t.Error("card not in stock got a photo address")
	}
	if u, ok := st.PageURLByNumber("OP18-001"); !ok || u != ligaOP+"OP18-001" {
		t.Errorf("PageURLByNumber = %q %v", u, ok)
	}
	body, err := os.ReadFile(filepath.Join(st.dir, photoPagesFile))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(body), "0.39") || strings.Contains(strings.ToLower(string(body)), "brl") {
		t.Errorf("photo file holds a price: %s", body)
	}
	if sets, _ := st.ListSets(); len(sets) != 0 {
		t.Errorf("photo file listed as a set: %v", sets)
	}
}

// A priced card's own address wins over a photo-only one in the number index.
func TestPhotoPagesDoNotOverrideDay(t *testing.T) {
	st := NewStore(t.TempDir(), nil)
	priced := CardDay{Number: "OP18-001", LowBRL: 2, URL: "priced"}
	if err := st.SaveDay(DaySnapshot{Set: "OP-18", Date: "2026-12-14", Cards: []CardDay{priced}}); err != nil {
		t.Fatal(err)
	}
	if err := st.SavePhotoPages("OP-18", map[string]string{"OP18-001": "photo", "OP18-002": "photo2"}); err != nil {
		t.Fatal(err)
	}
	if u, _ := st.PageURLByNumber("OP18-001"); u != "priced" {
		t.Errorf("OP18-001 = %q, want the priced address", u)
	}
	if u, _ := st.PageURLByNumber("OP18-002"); u != "photo2" {
		t.Errorf("OP18-002 = %q, want the photo address", u)
	}
	day, _, _ := st.LatestDay("OP-18")
	if len(day.Cards) != 1 || day.Cards[0].LowBRL != 2 {
		t.Errorf("day changed: %+v", day.Cards)
	}
}
