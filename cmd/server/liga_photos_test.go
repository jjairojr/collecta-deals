package main

import (
	"bytes"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"opdeals/internal/api"
	"opdeals/internal/cardimg"
	"opdeals/internal/game"
	"opdeals/internal/logx"
	"opdeals/internal/tracking"
	"opdeals/internal/trades"
)

const photoA = "https://repositorio.sbrauble.com/arquivos/in/pokemon_bkp/cd/123/abc.jpg"
const photoB = "https://repositorio.sbrauble.com/arquivos/in/pokemon_bkp/cd/123/def.jpg"

func TestLigaPhotoURL(t *testing.T) {
	cases := map[string]bool{
		photoA: true,
		"//repositorio.sbrauble.com/arquivos/up/prod/9/x.png": true,
		"http://repositorio.sbrauble.com/arquivos/in/a.jpg":   false,
		"https://evil.example/arquivos/in/a.jpg":              false,
		"https://repositorio.sbrauble.com/outro/a.jpg":        false,
		"https://repositorio.sbrauble.com/arquivos/in/a.html": false,
		"": false,
	}
	for raw, want := range cases {
		if _, got := ligaPhotoURL(raw); got != want {
			t.Errorf("ligaPhotoURL(%q) = %v, want %v", raw, got, want)
		}
	}
}

func TestReadLigaPhotoRowsKeepsOnlyConfirmed(t *testing.T) {
	sheet := "\ufeffjogo,sku,colecao,numero,variante,url_anuncio,url_foto,confere,motivo\n" +
		"pokemon,single|pokemon|klawf|088|foil jp|nm,SV1S,088,Foil JP,https://liga/x," + photoA + ",sim,\n" +
		"pokemon,single|pokemon|tom|070||nm,M2,070,,,,não,sem anúncio\n"
	rows, skipped, err := readLigaPhotoRows(strings.NewReader(sheet))
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 1 || rows[0].Number != "088" || rows[0].Variant != "Foil JP" || rows[0].Line != 2 {
		t.Fatalf("rows = %+v", rows)
	}
	if len(skipped) != 1 || skipped[0].Reason != "não conferida" {
		t.Fatalf("skipped = %+v", skipped)
	}
	if _, _, err := readLigaPhotoRows(strings.NewReader("jogo,sku\n")); err == nil {
		t.Fatal("sheet without url_foto must fail")
	}
}

// The 9 cards the CEO excluded on 14/12 never get a photo from the sheet, even
// with confere=sim, and the run lists them as "excluída".
func TestReadLigaPhotoRowsSkipsExcludedCards(t *testing.T) {
	sheet := "jogo,sku,colecao,numero,variante,url_anuncio,url_foto,confere,motivo\n" +
		"onepiece,single|onepiece|lead performers (alternate art)|op17-061-aa|alternate art jp|nm,OP17,OP17-061-AA,Alternate Art JP,," + photoA + ",sim,\n" +
		"pokemon,single|pokemon|jynx|062|foil jp|nm,SIT,062,Foil JP,," + photoA + ",não,variante errada, excluída pelo CEO\n"
	rows, skipped, err := readLigaPhotoRows(strings.NewReader(sheet))
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 0 {
		t.Fatalf("excluded cards came through: %+v", rows)
	}
	if len(skipped) != 2 {
		t.Fatalf("skipped = %+v", skipped)
	}
	for _, o := range skipped {
		if !strings.HasPrefix(o.Reason, "excluída") {
			t.Fatalf("line %d reason = %q, want excluída", o.Row.Line, o.Reason)
		}
	}
}

func card(set, number, name, variant, cond string) trades.Trade {
	return trades.Trade{Set: set, Number: number, Name: name, Variant: variant, Condition: cond, Qty: 1, Status: "holding"}
}

func row(g string, t trades.Trade, photo string) ligaPhotoRow {
	return ligaPhotoRow{Game: g, SKU: trades.SKU(g, t), Set: t.Set, Number: t.Number, Variant: t.Variant, Photo: photo}
}

func TestPlanLigaPhotosOnlyExactPairs(t *testing.T) {
	klawf := card("SV1S", "088", "Klawf", "Foil JP", "NM")
	klawfMP := card("SV1S", "088", "Klawf", "Foil JP", "MP")
	hancock := card("EB05", "EB05-028", "Boa Hancock (028) (Alternate Art)", "Foil", "NM")
	hancockPlain := card("EB-05", "EB05-028", "Boa Hancock (028)", "", "NM")
	gunko := card("OP18", "OP18-084", "Saint Gunko (084)", "Normal", "NM")
	mesprit := card("SSP", "204", "Mesprit (#204/191)", "Foil", "NM")
	tracked := card("M2", "092", "Ambipom", "Foil JP", "NM")
	cached := card("M3", "083", "Talonflame", "Foil JP", "NM")
	dupe := card("MEP", "013", "Mega Venusaur ex (#013)", "Foil", "NM")
	pkm := []trades.Trade{klawf, klawfMP, mesprit, tracked, cached, dupe,
		card("SV1S", "077", "Fletchinder", "JP", "NM"), card("SV1S", "077", "Fletchinder", "Foil JP", "NM"),
		card("SVP", "010", "Pikachu", "Foil", "NM"), card("SVP", "010", "Raichu", "Foil", "NM"),
		{Kind: trades.KindAccessory, Set: "SSP", Number: "204", Name: "Sleeve"},
	}
	op := []trades.Trade{hancock, hancockPlain, gunko}
	games := map[string]ligaPhotoGame{
		"pokemon": {
			ledger:  pkm,
			tracked: func(set, number string) bool { return set == "M2" && number == "092" },
			cached:  func(set, number string) bool { return set == "M3" && number == "083" },
		},
		"onepiece": {ledger: op, uniqueNums: true},
	}
	wrongVariant := row("pokemon", mesprit, photoA)
	wrongVariant.Variant = "Normal"
	wrongSet := row("pokemon", mesprit, photoA)
	wrongSet.Set = "PAL"
	rows := []ligaPhotoRow{
		row("pokemon", klawf, photoA),   // exact: cached (both conditions share the photo)
		row("pokemon", klawfMP, photoA), // same card, same photo: repeated
		row("onepiece", gunko, "//repositorio.sbrauble.com/arquivos/in/onepiece/1/g.jpg"),
		row("onepiece", hancock, photoA), // a plain print on the same number in another set
		row("pokemon", card("SV1S", "077", "Fletchinder", "JP", "NM"), photoA),
		row("pokemon", card("SVP", "010", "Pikachu", "Foil", "NM"), photoA),
		wrongVariant,
		wrongSet,
		row("pokemon", tracked, photoA),
		row("pokemon", cached, photoA),
		row("pokemon", card("PAR", "001", "Nobody", "", "NM"), photoA),
		row("pokemon", mesprit, "https://evil.example/arquivos/in/a.jpg"),
		row("lorcana", mesprit, photoA),
		row("pokemon", dupe, photoA),
		row("pokemon", dupe, photoB),
	}
	plan, outcomes := planLigaPhotos(rows, games)
	want := []string{
		"",
		"linha repetida",
		"",
		"outra carta ou variante no mesmo número",
		"outra carta ou variante no mesmo número",
		"outra carta ou variante no mesmo número",
		"variante não bate com o estoque",
		"coleção não bate com o estoque",
		"tem página de acompanhamento",
		"já tem foto",
		"sku fora do estoque",
		"foto fora de https://repositorio.sbrauble.com",
		"jogo desconhecido",
		"duas fotos diferentes para a mesma carta",
		"duas fotos diferentes para a mesma carta",
	}
	if len(outcomes) != len(want) {
		t.Fatalf("got %d outcomes, want %d", len(outcomes), len(want))
	}
	for i, w := range want {
		if outcomes[i].Reason != w {
			t.Errorf("row %d: reason %q, want %q", i, outcomes[i].Reason, w)
		}
	}
	if got := plan["pokemon"]["SV1S"]["088"]; got != photoA {
		t.Errorf("klawf photo = %q", got)
	}
	if got := plan["onepiece"]["OP18"]["OP18-084"]; got != "https://repositorio.sbrauble.com/arquivos/in/onepiece/1/g.jpg" {
		t.Errorf("gunko photo = %q", got)
	}
	n := 0
	for _, sets := range plan {
		for _, nums := range sets {
			n += len(nums)
		}
	}
	if n != 2 {
		t.Errorf("plan has %d photos, want 2: %+v", n, plan)
	}
}

func TestSeedMissingKeepsExistingArt(t *testing.T) {
	path := filepath.Join(t.TempDir(), "images.json")
	os.WriteFile(path, []byte(`{"SV1S/088":"`+photoB+`"}`), 0o644)
	s := cardimg.NewStore(path, nil, logx.New(io.Discard), game.Pokemon().ImageURLRe, false)
	n, err := s.SeedMissing("SV1S", map[string]string{"088": photoA, "089": photoA})
	if err != nil || n != 1 {
		t.Fatalf("SeedMissing = %d, %v", n, err)
	}
	var got map[string]string
	body, _ := os.ReadFile(path)
	json.Unmarshal(body, &got)
	if got["SV1S/088"] != photoB || got["SV1S/089"] != photoA {
		t.Fatalf("images.json = %v", got)
	}
}

// The whole run: the sheet goes in, the exact pair lands in the game's
// images.json, so /api/card-image serves it from the cache without Liga.
func TestBackfillLigaPhotosWritesImagesJSON(t *testing.T) {
	dir := t.TempDir()
	log := logx.New(io.Discard)
	g := game.Pokemon()
	ledger := trades.NewStore(filepath.Join(dir, "trades-pkm.json"), log)
	klawf := card("SV1S", "088", "Klawf", "Foil JP", "NM")
	if _, err := ledger.Add(klawf); err != nil {
		t.Fatal(err)
	}
	if _, err := ledger.Add(card("M2", "092", "Ambipom", "Foil JP", "NM")); err != nil {
		t.Fatal(err)
	}
	track := tracking.NewStore(filepath.Join(dir, "tracking-pkm"), log)
	if err := track.SaveDay(tracking.DaySnapshot{Set: "M2", Date: "2026-12-13", Cards: []tracking.CardDay{{Number: "092", URL: "https://www.ligapokemon.com.br/x"}}}); err != nil {
		t.Fatal(err)
	}
	imgPath := filepath.Join(dir, "tracking-pkm", "images.json")
	gs := &api.GameStack{Game: g, Track: track, Trades: ledger, Cardimg: cardimg.NewStore(imgPath, nil, log, g.ImageURLRe, g.UniqueCardNumbers)}

	sheet := filepath.Join(dir, "fotos.csv")
	os.WriteFile(sheet, []byte("jogo,sku,colecao,numero,variante,url_foto,confere\n"+
		"pokemon,"+trades.SKU("pokemon", klawf)+",SV1S,088,Foil JP,"+photoA+",sim\n"+
		"pokemon,single|pokemon|ambipom|092|foil jp|nm,M2,092,Foil JP,"+photoA+",sim\n"), 0o644)

	var out bytes.Buffer
	if err := backfillLigaPhotos(sheet, true, map[string]*api.GameStack{"pokemon": gs}, &out); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(imgPath); !os.IsNotExist(err) {
		t.Fatalf("dry run wrote images.json")
	}
	out.Reset()
	if err := backfillLigaPhotos(sheet, false, map[string]*api.GameStack{"pokemon": gs}, &out); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out.String(), "fotos gravadas: 1 de 2 linhas") || !strings.Contains(out.String(), "tem página de acompanhamento") {
		t.Fatalf("report:\n%s", out.String())
	}
	reloaded := cardimg.NewStore(imgPath, nil, log, g.ImageURLRe, g.UniqueCardNumbers)
	if !reloaded.Cached("SV1S", "088") || reloaded.Cached("M2", "092") {
		t.Fatalf("images.json does not hold exactly the Klawf photo")
	}
}
