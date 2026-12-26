package main

import (
	"encoding/csv"
	"fmt"
	"io"
	"net/url"
	"os"
	"path"
	"sort"
	"strings"

	"opdeals/internal/api"
	"opdeals/internal/model"
	"opdeals/internal/trades"
)

// Cards with no TCGplayer product and no Liga tracking page have no art: the
// site's /img answers 404. Their only photo is the one on our own Liga listing,
// and production cannot reach Liga (Cloudflare). So the photos are checked by
// hand into a sheet, and -backfill-liga-photos caches each exact pair into the
// game's images.json locally; scripts/sync-up.sh -i then pushes it and reloads
// prod. A row is cached only when it names one card and one variant in the
// ledger: any doubt leaves the card without a photo.

const ligaPhotoHost = "repositorio.sbrauble.com"

// ligaPhotoRow is one confirmed row of the sheet.
type ligaPhotoRow struct {
	Line    int
	Game    string
	SKU     string
	Set     string
	Number  string
	Variant string
	Photo   string
}

// ligaPhotoOutcome says what happened to one row; Reason is empty when the photo
// was (or, in a dry run, would be) cached.
type ligaPhotoOutcome struct {
	Row    ligaPhotoRow
	Set    string
	Number string
	URL    string
	Reason string
}

// ligaPhotoGame is what the planner needs from one game.
type ligaPhotoGame struct {
	ledger     []trades.Trade
	uniqueNums bool
	// cached reports art the image cache already serves for the card.
	cached func(set, number string) bool
	// tracked reports a Liga tracking page for the card, whose art the regular
	// -backfill-images resolves.
	tracked func(set, number string) bool
}

func confirmedValue(v string) bool {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "sim", "s", "yes", "y", "true", "ok", "1", "x", "✓":
		return true
	}
	return false
}

// readLigaPhotoRows reads the sheet by column name (jogo, sku, colecao, numero,
// variante, url_foto, confere). Rows not confirmed come back as outcomes.
func readLigaPhotoRows(r io.Reader) ([]ligaPhotoRow, []ligaPhotoOutcome, error) {
	cr := csv.NewReader(r)
	cr.FieldsPerRecord = -1
	header, err := cr.Read()
	if err != nil {
		return nil, nil, fmt.Errorf("liga photos: read header: %w", err)
	}
	col := map[string]int{}
	for i, h := range header {
		h = strings.ToLower(strings.TrimSpace(strings.TrimPrefix(h, "\ufeff")))
		col[h] = i
	}
	for _, need := range []string{"jogo", "sku", "url_foto", "confere"} {
		if _, ok := col[need]; !ok {
			return nil, nil, fmt.Errorf("liga photos: missing column %q", need)
		}
	}
	get := func(rec []string, name string) string {
		i, ok := col[name]
		if !ok || i >= len(rec) {
			return ""
		}
		return strings.TrimSpace(rec[i])
	}
	var rows []ligaPhotoRow
	var skipped []ligaPhotoOutcome
	line := 1
	for {
		rec, err := cr.Read()
		if err == io.EOF {
			break
		}
		line++
		if err != nil {
			return nil, nil, fmt.Errorf("liga photos: line %d: %w", line, err)
		}
		row := ligaPhotoRow{
			Line:    line,
			Game:    strings.ToLower(get(rec, "jogo")),
			SKU:     get(rec, "sku"),
			Set:     get(rec, "colecao"),
			Number:  get(rec, "numero"),
			Variant: get(rec, "variante"),
			Photo:   get(rec, "url_foto"),
		}
		if row.Game == "" && row.SKU == "" {
			continue
		}
		if api.NoAutoArt(row.SKU) {
			skipped = append(skipped, ligaPhotoOutcome{Row: row, Reason: "excluída (variante errada, decisão do CEO)"})
			continue
		}
		if !confirmedValue(get(rec, "confere")) {
			skipped = append(skipped, ligaPhotoOutcome{Row: row, Reason: "não conferida"})
			continue
		}
		rows = append(rows, row)
	}
	return rows, skipped, nil
}

// ligaPhotoURL accepts only an https image on the Liga image host, the one the
// site already proxies.
func ligaPhotoURL(raw string) (string, bool) {
	raw = strings.TrimSpace(raw)
	if strings.HasPrefix(raw, "//") {
		raw = "https:" + raw
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Host != ligaPhotoHost || u.User != nil {
		return "", false
	}
	if !strings.HasPrefix(u.Path, "/arquivos/") {
		return "", false
	}
	switch strings.ToLower(path.Ext(u.Path)) {
	case ".jpg", ".jpeg", ".png", ".webp":
	default:
		return "", false
	}
	return u.String(), true
}

func fold(s string) string { return strings.Join(strings.Fields(strings.ToLower(s)), " ") }

func isSingle(t trades.Trade) bool { return t.Kind == "" || t.Kind == trades.KindSingle }

// planLigaPhotos checks every confirmed row against its game's ledger and
// returns the photos to cache (game → set → number → url) and one outcome per
// row. A row is cached only when its SKU names cards of one set and number, no
// other card or variant sits on that number, and the card has neither cached
// art nor a tracking page.
func planLigaPhotos(rows []ligaPhotoRow, games map[string]ligaPhotoGame) (map[string]map[string]map[string]string, []ligaPhotoOutcome) {
	type spot struct{ game, set, number string }
	outcomes := make([]ligaPhotoOutcome, 0, len(rows))
	chosen := map[spot]int{} // spot → index into outcomes of the row that claimed it
	for _, row := range rows {
		out := ligaPhotoOutcome{Row: row}
		outcomes = append(outcomes, out)
		idx := len(outcomes) - 1
		reject := func(reason string) { outcomes[idx].Reason = reason }

		g, ok := games[row.Game]
		if !ok {
			reject("jogo desconhecido")
			continue
		}
		photo, ok := ligaPhotoURL(row.Photo)
		if !ok {
			reject("foto fora de https://" + ligaPhotoHost)
			continue
		}
		outcomes[idx].URL = photo
		sku := fold(row.SKU)
		var matches []trades.Trade
		for _, t := range g.ledger {
			if isSingle(t) && fold(trades.SKU(row.Game, t)) == sku {
				matches = append(matches, t)
			}
		}
		if len(matches) == 0 {
			reject("sku fora do estoque")
			continue
		}
		set := strings.TrimSpace(matches[0].Set)
		number := model.NormalizeNumber(matches[0].Number)
		name, variant := fold(matches[0].Name), fold(matches[0].Variant)
		split := false
		for _, t := range matches[1:] {
			if !strings.EqualFold(strings.TrimSpace(t.Set), set) || model.NormalizeNumber(t.Number) != number {
				split = true
			}
		}
		if split {
			reject("sku em mais de uma coleção")
			continue
		}
		outcomes[idx].Set, outcomes[idx].Number = set, number
		if set == "" || number == "" {
			reject("carta sem coleção ou número")
			continue
		}
		if row.Set != "" && !strings.EqualFold(strings.TrimSpace(row.Set), set) {
			reject("coleção não bate com o estoque")
			continue
		}
		if row.Number != "" && model.NormalizeNumber(row.Number) != number {
			reject("número não bate com o estoque")
			continue
		}
		if fold(row.Variant) != variant {
			reject("variante não bate com o estoque")
			continue
		}
		crowded := false
		for _, t := range g.ledger {
			if !isSingle(t) || model.NormalizeNumber(t.Number) != number {
				continue
			}
			if !g.uniqueNums && !strings.EqualFold(strings.TrimSpace(t.Set), set) {
				continue
			}
			if fold(t.Name) != name || fold(t.Variant) != variant {
				crowded = true
				break
			}
		}
		if crowded {
			reject("outra carta ou variante no mesmo número")
			continue
		}
		if g.tracked != nil && g.tracked(set, number) {
			reject("tem página de acompanhamento")
			continue
		}
		if g.cached != nil && g.cached(set, number) {
			reject("já tem foto")
			continue
		}
		k := spot{row.Game, set, number}
		if prev, ok := chosen[k]; ok {
			if outcomes[prev].URL != photo {
				if outcomes[prev].Reason == "" {
					outcomes[prev].Reason = "duas fotos diferentes para a mesma carta"
				}
				reject("duas fotos diferentes para a mesma carta")
			} else {
				reject("linha repetida")
			}
			continue
		}
		chosen[k] = idx
	}
	plan := map[string]map[string]map[string]string{}
	for k, idx := range chosen {
		if outcomes[idx].Reason != "" {
			continue
		}
		if plan[k.game] == nil {
			plan[k.game] = map[string]map[string]string{}
		}
		if plan[k.game][k.set] == nil {
			plan[k.game][k.set] = map[string]string{}
		}
		plan[k.game][k.set][k.number] = outcomes[idx].URL
	}
	return plan, outcomes
}

// trackedCard mirrors api.Server.cardPageURL: a card has a tracking page when
// its set's latest capture lists it, or, for globally numbered games, any set does.
func trackedCard(gs *api.GameStack) func(set, number string) bool {
	return func(set, number string) bool {
		if gs.Track == nil {
			return false
		}
		if day, ok, err := gs.Track.LatestDay(set); err == nil && ok {
			for _, c := range day.Cards {
				if model.NormalizeNumber(c.Number) == number {
					return true
				}
			}
		}
		if gs.Game.UniqueCardNumbers {
			if _, ok := gs.Track.PageURLByNumber(number); ok {
				return true
			}
		}
		return false
	}
}

// backfillLigaPhotos reads the sheet at sheetPath, caches the exact pairs into
// each game's images.json (unless dry) and writes one line per row to out.
func backfillLigaPhotos(sheetPath string, dry bool, stacks map[string]*api.GameStack, out io.Writer) error {
	f, err := os.Open(sheetPath)
	if err != nil {
		return fmt.Errorf("liga photos: %w", err)
	}
	defer f.Close()
	rows, skipped, err := readLigaPhotoRows(f)
	if err != nil {
		return err
	}
	games := map[string]ligaPhotoGame{}
	for id, gs := range stacks {
		if gs == nil || gs.Trades == nil || gs.Cardimg == nil {
			continue
		}
		ledger, err := gs.Trades.List()
		if err != nil {
			return fmt.Errorf("liga photos: %s ledger: %w", id, err)
		}
		games[id] = ligaPhotoGame{
			ledger:     ledger,
			uniqueNums: gs.Game.UniqueCardNumbers,
			cached:     gs.Cardimg.Cached,
			tracked:    trackedCard(gs),
		}
	}
	plan, outcomes := planLigaPhotos(rows, games)
	outcomes = append(outcomes, skipped...)
	sort.SliceStable(outcomes, func(i, j int) bool { return outcomes[i].Row.Line < outcomes[j].Row.Line })

	added := map[string]int{}
	gameIDs := make([]string, 0, len(plan))
	for id := range plan {
		gameIDs = append(gameIDs, id)
	}
	sort.Strings(gameIDs)
	for _, id := range gameIDs {
		for set, urls := range plan[id] {
			if dry {
				added[id] += len(urls)
				continue
			}
			n, err := stacks[id].Cardimg.SeedMissing(set, urls)
			if err != nil {
				return fmt.Errorf("liga photos: save %s images: %w", id, err)
			}
			added[id] += n
		}
	}

	ok := 0
	for _, o := range outcomes {
		if o.Reason == "" {
			ok++
			fmt.Fprintf(out, "ok    linha %d %s %s/%s %s\n", o.Row.Line, o.Row.Game, o.Set, o.Number, o.URL)
			continue
		}
		fmt.Fprintf(out, "pula  linha %d %s %s: %s\n", o.Row.Line, o.Row.Game, o.Row.SKU, o.Reason)
	}
	verb := "gravadas"
	if dry {
		verb = "seriam gravadas (teste, nada gravado)"
	}
	fmt.Fprintf(out, "fotos %s: %d de %d linhas\n", verb, ok, len(outcomes))
	for _, id := range gameIDs {
		fmt.Fprintf(out, "  %s: %d\n", id, added[id])
	}
	return nil
}
