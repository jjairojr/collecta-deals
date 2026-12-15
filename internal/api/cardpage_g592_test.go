package api

import (
	"testing"

	"opdeals/internal/game"
	"opdeals/internal/tracking"
)

// G592: the photo of a stocked card below the price minimum finds its Liga page
// through the photo-only address, also when the storefront sends "OP18" and the
// Liga set is "OP-18".
func TestCardPageURLPhotoOnlyG592(t *testing.T) {
	st := tracking.NewStore(t.TempDir(), nil)
	u := "https://www.ligaonepiece.com.br/?view=cards/card&ed=OP-18&num=OP18-001"
	if err := st.SavePhotoPages("OP-18", map[string]string{"OP18-001": u}); err != nil {
		t.Fatal(err)
	}
	gs := &GameStack{Game: game.OnePiece(), Track: st}
	s := &Server{}
	if got := s.cardPageURL(gs, "OP-18", "OP18-001"); got != u {
		t.Errorf("same set = %q, want %q", got, u)
	}
	if got := s.cardPageURL(gs, "OP18", "op18-001"); got != u {
		t.Errorf("storefront set = %q, want %q", got, u)
	}
	if got := s.cardPageURL(gs, "OP18", "OP18-002"); got != "" {
		t.Errorf("card without address = %q, want empty", got)
	}
}
