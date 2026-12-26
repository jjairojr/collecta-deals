package trades

import (
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"
)

func slugify(s string) string {
	var b strings.Builder
	dash := false
	for _, r := range norm.NFD.String(strings.ToLower(s)) {
		if unicode.Is(unicode.Mn, r) {
			continue
		}
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			dash = false
			continue
		}
		if !dash && b.Len() > 0 {
			b.WriteByte('-')
			dash = true
		}
	}
	return strings.TrimSuffix(b.String(), "-")
}

func SlugBase(t Trade) string {
	parts := make([]string, 0, 4)
	for _, p := range []string{t.Name, t.Number, t.Variant, t.Condition} {
		if p != "" {
			parts = append(parts, p)
		}
	}
	return slugify(strings.Join(parts, "-"))
}

func Slug(gameID string, t Trade) string {
	base := t.Slug
	if base == "" {
		base = SlugBase(t)
	}
	return slugify(gameID + "-" + base)
}

// WithFormerSlugs devolve os slugs antigos do lote com os de add no fim, sem
// repetir, sem vazio e sem o slug atual (G1241): o site só leva ao endereço de
// hoje o que não é mais o endereço de hoje. Lista vazia vira nil, para o campo
// sumir do JSON. A lista recebida não muda.
func WithFormerSlugs(former []string, current string, add ...string) []string {
	var out []string
	seen := make(map[string]bool, len(former)+len(add))
	for _, list := range [][]string{former, add} {
		for _, s := range list {
			if s == "" || s == current || seen[s] {
				continue
			}
			seen[s] = true
			out = append(out, s)
		}
	}
	return out
}
