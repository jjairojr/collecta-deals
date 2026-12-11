package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"opdeals/internal/cardimg"
	"opdeals/internal/game"
	"opdeals/internal/logx"
	"opdeals/internal/tracking"
)

// oneColorArt answers as one game's Liga: every card page shows art of a single color.
type oneColorArt struct {
	art  string
	body []byte
}

func (a oneColorArt) Get(_ context.Context, url string) ([]byte, error) {
	switch url {
	case "https:" + a.art:
		return a.body, nil
	case "page":
		return []byte(`<img src="` + a.art + `">`), nil
	}
	return nil, errors.New("not found: " + url)
}

func gameWithArt(t *testing.T, g game.Game, art string, c color.Color, sets ...string) *GameStack {
	t.Helper()
	im := image.NewRGBA(image.Rect(0, 0, 200, 279))
	draw.Draw(im, im.Bounds(), image.NewUniform(c), image.Point{}, draw.Src)
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, im, nil); err != nil {
		t.Fatal(err)
	}
	log := logx.New(io.Discard)
	track := tracking.NewStore(t.TempDir(), log)
	for _, set := range sets {
		day := tracking.DaySnapshot{Set: set, Date: "2026-12-11", Cards: []tracking.CardDay{{Number: "001", URL: "page"}}}
		if err := track.SaveDay(day); err != nil {
			t.Fatal(err)
		}
	}
	return &GameStack{Game: g, Track: track, Cardimg: cardimg.NewStore(filepath.Join(t.TempDir(), "images.json"), oneColorArt{art: art, body: buf.Bytes()}, log, g.ImageURLRe, g.UniqueCardNumbers)}
}

// cellColors reads the middle of each card in the exported grid.
func cellColors(t *testing.T, body []byte, cells int) []string {
	t.Helper()
	im, err := png.Decode(bytes.NewReader(body))
	if err != nil {
		t.Fatalf("not a PNG: %v", err)
	}
	var out []string
	for x := 114; x < im.Bounds().Dx() && len(out) < cells; x += 214 {
		r, _, b, _ := im.At(x, 150).RGBA()
		switch {
		case r > 0xc000 && b < 0x4000:
			out = append(out, "one piece")
		case b > 0xc000 && r < 0x4000:
			out = append(out, "pokemon")
		default:
			out = append(out, "vazio")
		}
	}
	return out
}

func TestExportImageUsesEachCardsOwnGame(t *testing.T) {
	s := &Server{defaultGame: "onepiece", games: map[string]*GameStack{
		"onepiece": gameWithArt(t, game.OnePiece(), "//repositorio.sbrauble.com/arquivos/in/onepiece/81/a-b-c.jpg", color.RGBA{255, 0, 0, 255}, "P", "OP16"),
		"pokemon":  gameWithArt(t, game.Pokemon(), "//repositorio.sbrauble.com/arquivos/in/pokemon_bkp/cd/700/a-b-c.jpg", color.RGBA{0, 0, 255, 255}, "P", "SV1"),
	}}
	card := func(game, set string) map[string]string {
		return map[string]string{"game": game, "set": set, "number": "001"}
	}
	for name, tc := range map[string]struct {
		screen string
		cards  []map[string]string
		want   []string
	}{
		"two games":               {"onepiece", []map[string]string{card("onepiece", "OP16"), card("pokemon", "SV1")}, []string{"one piece", "pokemon"}},
		"same set and number":     {"pokemon", []map[string]string{card("onepiece", "P"), card("pokemon", "P")}, []string{"one piece", "pokemon"}},
		"old pick, without game":  {"pokemon", []map[string]string{card("", "SV1")}, []string{"pokemon"}},
		"old panel, without game": {"onepiece", []map[string]string{{"set": "OP16", "number": "001"}}, []string{"one piece"}},
	} {
		t.Run(name, func(t *testing.T) {
			body, err := json.Marshal(map[string]any{"cards": tc.cards})
			if err != nil {
				t.Fatal(err)
			}
			rec := httptest.NewRecorder()
			s.handleExportImage(rec, httptest.NewRequest(http.MethodPost, "/api/export/image?game="+tc.screen, bytes.NewReader(body)))
			if rec.Code != http.StatusOK {
				t.Fatalf("status %d %s", rec.Code, rec.Body.String())
			}
			got := cellColors(t, rec.Body.Bytes(), len(tc.cards))
			for i := range tc.want {
				if i >= len(got) || got[i] != tc.want[i] {
					t.Fatalf("got %v, want %v", got, tc.want)
				}
			}
		})
	}
}
