package main

import (
	"testing"

	"opdeals/internal/tracking"
)

// -backfill-images resolves the photo-only pages too, so their art reaches
// images.json locally and production never has to open the Liga page (G592).
func TestBackfillItemsIncludesPhotoPagesG592(t *testing.T) {
	st := tracking.NewStore(t.TempDir(), nil)
	day := tracking.DaySnapshot{Set: "OP-18", Date: "2026-12-14", Cards: []tracking.CardDay{
		{Number: "OP18-029", LowBRL: 5.5, URL: "priced-029"},
	}}
	if err := st.SaveDay(day); err != nil {
		t.Fatal(err)
	}
	if err := st.SavePhotoPages("OP-18", map[string]string{"OP18-001": "photo-001", "OP18-029": "photo-029"}); err != nil {
		t.Fatal(err)
	}
	items, sets, err := backfillItems(st)
	if err != nil {
		t.Fatal(err)
	}
	if sets != 1 {
		t.Errorf("sets = %d, want 1 (photo-pages.json is not a set)", sets)
	}
	got := map[string]string{}
	for _, it := range items {
		if _, dup := got[it.Number]; dup {
			t.Errorf("%s listed twice", it.Number)
		}
		got[it.Number] = it.PageURL
	}
	if got["OP18-029"] != "priced-029" {
		t.Errorf("OP18-029 = %q, want the priced address", got["OP18-029"])
	}
	if got["OP18-001"] != "photo-001" {
		t.Errorf("OP18-001 = %q, want the photo address", got["OP18-001"])
	}
	if len(items) != 2 {
		t.Errorf("items = %d, want 2", len(items))
	}
}
