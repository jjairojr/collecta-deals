package avaliacoes

import (
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"
)

var t0 = time.Date(2026, 12, 18, 20, 0, 0, 0, time.UTC)

func TestMissingFileLoadsEmpty(t *testing.T) {
	s := NewStore(filepath.Join(t.TempDir(), "nao-existe", "avaliacoes.json"))
	all, err := s.Reviewed()
	if err != nil || len(all) != 0 {
		t.Fatalf("arquivo ausente: %v %v", all, err)
	}
	if n, err := s.LowUnseen(); err != nil || n != 0 {
		t.Fatalf("contador com arquivo ausente: %d %v", n, err)
	}
	if _, err := s.ByToken(strings.Repeat("a", 32)); !errors.Is(err, ErrToken) {
		t.Fatalf("token num arquivo ausente: %v", err)
	}
}

func TestEmptyFileLoadsEmpty(t *testing.T) {
	path := filepath.Join(t.TempDir(), "avaliacoes.json")
	if err := os.WriteFile(path, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if all, err := NewStore(path).Reviewed(); err != nil || len(all) != 0 {
		t.Fatalf("arquivo vazio: %v %v", all, err)
	}
}

// Um arquivo de uma versão anterior, sem resposta, oculta, vista nem nota por item,
// e com um campo que esta versão não conhece, abre sem erro e mantém tudo.
func TestOldFileLoads(t *testing.T) {
	path := filepath.Join(t.TempDir(), "avaliacoes.json")
	old := `{"entradas":[
	  {"pedidoId":"o1","pedidoNumero":7,"token":"0123456789abcdef0123456789abcdef","criadoEm":"2026-12-10T10:00:00Z"},
	  {"pedidoId":"o2","pedidoNumero":8,"token":"fedcba9876543210fedcba9876543210","criadoEm":"2026-12-10T10:00:00Z",
	   "avaliacao":{"nota":2,"nomeExibido":"Ana S.","em":"2026-12-11T10:00:00Z","campoNovoDeOutraVersao":1}}
	]}`
	if err := os.WriteFile(path, []byte(old), 0o600); err != nil {
		t.Fatal(err)
	}
	s := NewStore(path)
	all, err := s.Reviewed()
	if err != nil || len(all) != 1 || all[0].OrderNumber != 8 || all[0].Review.Stars != 2 {
		t.Fatalf("arquivo antigo: %+v %v", all, err)
	}
	if n, _ := s.LowUnseen(); n != 1 {
		t.Fatalf("nota 2 não vista deveria contar 1, deu %d", n)
	}
	tok, done, err := s.TokenFor("o1", 7, t0)
	if err != nil || done || tok != "0123456789abcdef0123456789abcdef" {
		t.Fatalf("token antigo mudou: %q %v %v", tok, done, err)
	}
}

func TestNewFileRoundTrip(t *testing.T) {
	path := filepath.Join(t.TempDir(), "avaliacoes.json")
	s := NewStore(path)
	tok, done, err := s.TokenFor("o1", 1, t0)
	if err != nil || done || !ValidToken(tok) {
		t.Fatalf("token novo: %q %v %v", tok, done, err)
	}
	again, _, _ := s.TokenFor("o1", 1, t0.Add(time.Hour))
	if again != tok {
		t.Fatal("o mesmo pedido ganhou outro token")
	}
	other, _, _ := s.TokenFor("o2", 2, t0)
	if other == tok {
		t.Fatal("dois pedidos com o mesmo token")
	}
	rv := Review{Stars: 5, Comment: "Chegou bem embalado", DisplayName: "Maria S.", City: "Goiânia-GO", At: t0,
		Items: []ItemStars{{Line: 0, SKU: "single|onepiece|teach|op16-080||", Name: "Teach", Stars: 4}}}
	if _, err := s.Submit(tok, rv); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Submit(tok, rv); !errors.Is(err, ErrDone) {
		t.Fatalf("segundo envio: %v", err)
	}
	if _, done, _ := s.TokenFor("o1", 1, t0); !done {
		t.Fatal("pedido avaliado deveria dizer done")
	}
	if info, err := os.Stat(path); err != nil || info.Mode().Perm() != 0o600 {
		t.Fatalf("permissão do arquivo: %v %v", info, err)
	}
	// Outro Store no mesmo arquivo lê o que foi gravado.
	all, err := NewStore(path).Reviewed()
	if err != nil || len(all) != 1 || all[0].Review.Comment != "Chegou bem embalado" || all[0].Review.Items[0].Stars != 4 {
		t.Fatalf("releitura: %+v %v", all, err)
	}
}

func TestSubmitIgnoresPanelFields(t *testing.T) {
	s := NewStore(filepath.Join(t.TempDir(), "a.json"))
	tok, _, _ := s.TokenFor("o1", 1, t0)
	e, err := s.Submit(tok, Review{Stars: 1, DisplayName: "A", At: t0, Reply: &Reply{Text: "x"}, Hidden: &Hidden{Reason: "spam"}, SeenAt: t0})
	if err != nil {
		t.Fatal(err)
	}
	if e.Review.Reply != nil || e.Review.Hidden != nil || !e.Review.SeenAt.IsZero() {
		t.Fatalf("o envio do cliente não pode trazer resposta, oculta ou vista: %+v", e.Review)
	}
}

func TestPanelActions(t *testing.T) {
	s := NewStore(filepath.Join(t.TempDir(), "a.json"))
	tok, _, _ := s.TokenFor("o1", 1, t0)
	if _, err := s.Submit(tok, Review{Stars: 2, DisplayName: "Ana S.", At: t0}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Hide("o1", "nota baixa", t0); !errors.Is(err, ErrReason) {
		t.Fatalf("ocultar por nota baixa: %v", err)
	}
	if _, err := s.Hide("o1", ReasonSpam, t0); err != nil {
		t.Fatal(err)
	}
	all, _ := s.Reviewed()
	if all[0].Visible() || StoreSummary(all).Count != 0 {
		t.Fatal("oculta não pode entrar na nota da loja")
	}
	if _, err := s.Show("o1"); err != nil {
		t.Fatal(err)
	}
	if e, err := s.SetReply("o1", "  Obrigado, Ana! \x00", t0); err != nil || e.Review.Reply.Text != "Obrigado, Ana!" {
		t.Fatalf("resposta: %+v %v", e.Review, err)
	}
	if _, err := s.SetReply("o1", strings.Repeat("a", MaxReply+1), t0); !errors.Is(err, ErrReply) {
		t.Fatalf("resposta longa: %v", err)
	}
	if e, _ := s.SetReply("o1", "", t0); e.Review.Reply != nil {
		t.Fatal("resposta vazia deveria tirar a resposta")
	}
	if _, err := s.Hide("o9", ReasonSpam, t0); !errors.Is(err, ErrNotFound) {
		t.Fatalf("pedido sem avaliação: %v", err)
	}
	if n, _ := s.LowUnseen(); n != 1 {
		t.Fatalf("contador antes de ver: %d", n)
	}
	if n, err := s.MarkSeen(t0); err != nil || n != 1 {
		t.Fatalf("marcar vistas: %d %v", n, err)
	}
	if n, _ := s.LowUnseen(); n != 0 {
		t.Fatalf("contador depois de ver: %d", n)
	}
}

func TestSummaries(t *testing.T) {
	mk := func(stars int, at time.Duration, hidden bool, items ...ItemStars) Entry {
		r := &Review{Stars: stars, DisplayName: "X", At: t0.Add(at), Items: items}
		if hidden {
			r.Hidden = &Hidden{Reason: ReasonOffend}
		}
		return Entry{Review: r}
	}
	teach := "single|onepiece|teach|op16-080||"
	all := []Entry{ // da mais nova para a mais velha, como Reviewed devolve
		mk(5, 7*time.Hour, false, ItemStars{SKU: teach, Stars: 5}),
		mk(4, 6*time.Hour, false),
		mk(1, 5*time.Hour, true, ItemStars{SKU: teach, Stars: 1}),
		mk(3, 4*time.Hour, false, ItemStars{SKU: "other", StockSKU: teach, Stars: 4}),
		mk(4, 3*time.Hour, false),
		mk(5, 2*time.Hour, false),
		mk(2, time.Hour, false, ItemStars{SKU: "other", Stars: 2}),
	}
	s := StoreSummary(all)
	if s.Count != 6 || len(s.Latest) != LatestPublic || s.Average != 3.8 {
		t.Fatalf("loja: %+v", s)
	}
	p := ForProduct(all, strings.ToUpper(teach))
	if p.Count != 2 || p.Average != 4.5 {
		t.Fatalf("produto: %+v", p)
	}
	if none := ForProduct(all, "nada"); none.Count != 0 || none.Average != 0 {
		t.Fatalf("produto sem avaliação: %+v", none)
	}
	if empty := StoreSummary(nil); empty.Count != 0 || len(empty.Latest) != 0 {
		t.Fatalf("sem avaliação: %+v", empty)
	}
}

func TestDisplayNameAndCity(t *testing.T) {
	cases := map[string]string{
		"maria aparecida da silva": "Maria S.",
		"  JOÃO  ":                 "João",
		"":                         "Cliente",
		"Ana Ávila":                "Ana Á.",
		"Ana 123":                  "Ana",
	}
	for in, want := range cases {
		if got := DisplayName(in); got != want {
			t.Errorf("DisplayName(%q) = %q, quer %q", in, got, want)
		}
	}
	if got := CityLabel(" Goiânia ", "go"); got != "Goiânia-GO" {
		t.Errorf("cidade: %q", got)
	}
	if got := CityLabel("Goiânia", ""); got != "" {
		t.Errorf("sem UF não mostra cidade: %q", got)
	}
}

func TestComment(t *testing.T) {
	for _, bad := range []string{"veja http://x.y", "www.loja", "compre em loja.com.br", "site.COM",
		// Lote 257 A3: link de verdade segue recusado, em qualquer caixa.
		"HTTPS://golpe.test", "Www.Golpe", "chama no wa.me/5562999999999", "Chama no Wa.Me",
		"compre em golpe.com", "golpe.net", "golpe.Com.br", "golpe.COM.BR", "bit.ly", "loja.xyz/oferta", "Loja.Site/promo"} {
		if _, err := CleanComment(bad); !errors.Is(err, ErrLink) {
			t.Errorf("%q deveria dar link: %v", bad, err)
		}
	}
	for _, ok := range []string{"Muito bom. Com certeza volto", "Chegou rápido, 10/10", "Carta perfeita.Obrigado",
		// Lote 257 A3: ponto colado seguido de maiúscula ou de palavra comum não é link.
		"Gostei muito.Com certeza volto", "Chegou rápido.Br de qualidade", "Recomendo.Site organizado",
		"Gostei muito.comprei de novo", "Chegou certinho.recomendo", "Tudo ok.Net zero de problema",
		// Lote 257 A3, reprovação do QA: barra depois de frase colada não é caminho de link.
		"Chegou certinho.Carta/caixa perfeitas"} {
		if _, err := CleanComment(ok); err != nil {
			t.Errorf("%q não tem link: %v", ok, err)
		}
	}
	if _, err := CleanComment(strings.Repeat("á", MaxComment)); err != nil {
		t.Errorf("1.000 letras com acento cabem: %v", err)
	}
	if _, err := CleanComment(strings.Repeat("a", MaxComment+1)); !errors.Is(err, ErrComment) {
		t.Errorf("1.001 letras: %v", err)
	}
	if got, _ := CleanComment("linha 1\nlinha\t2\x07"); got != "linha 1\nlinha 2" {
		t.Errorf("limpeza: %q", got)
	}
}

// oldLink é a regra de link de antes do lote 257 A3, guardada aqui só para comparar.
var oldLink = regexp.MustCompile(`(?i)(https?://|www\.|\b[a-z0-9-]+\.(com|net|org|br|io|ly|gg|xyz|app|site|shop|store|link|info)\b)`)

// TestLinkOldVsNew compara a regra antiga e a nova caso a caso, como o QA fez na reprovação do #340.
func TestLinkOldVsNew(t *testing.T) {
	for _, c := range []struct {
		text     string
		old, new bool
	}{
		// Subdomínio: a antiga recusava, a 9801d86 deixava passar, a nova recusa.
		{"m.facebook.com", true, true},
		{"loja.golpe.com", true, true},
		{"pay.golpe.net", true, true},
		{"Visite loja.golpe.com hoje", true, true},
		{"compre em www.loja.golpe.com.br/x", true, true},
		{"golpe.com.", true, true},
		{"loja.golpe.COM", true, true},
		// Caminho: só vale com final da lista ou final que não é começo de frase.
		{"loja.xyz/oferta", true, true},
		{"Loja.Site/promo", true, true},
		{"golpe.top/oferta", false, true},
		{"Chegou certinho.Carta/caixa perfeitas", false, false},
		// Começo de frase colado: a antiga recusava, a nova aceita.
		{"Gostei muito.Com certeza volto", true, false},
		{"Recomendo.Site organizado", true, false},
		// Sem link nas duas.
		{"Carta perfeita.Obrigado", false, false},
		{"Chegou rápido, 10/10", false, false},
		{"Nota 10. Com certeza", false, false},
		{"Muito bom...Com certeza", false, false},
		{"café.com", false, false},
	} {
		if got := oldLink.MatchString(c.text); got != c.old {
			t.Errorf("regra antiga %q = %v, esperado %v", c.text, got, c.old)
		}
		if got := HasLink(c.text); got != c.new {
			t.Errorf("regra nova %q = %v, esperado %v", c.text, got, c.new)
		}
	}
}

// TestLinkNoLooser garante que tudo que a regra antiga recusava, com final em minúscula ou
// tudo em maiúscula, a nova também recusa, inclusive com subdomínio na frente.
func TestLinkNoLooser(t *testing.T) {
	ends := make([]string, 0, len(linkEnds)*2)
	for e := range linkEnds {
		ends = append(ends, e, strings.ToUpper(e))
	}
	n := 0
	for _, pre := range []string{"", "Visite ", "m.", "loja.", "pay.golpe.", "Muito bom.", "10.", "a-b."} {
		for _, label := range []string{"golpe", "x", "Loja", "loja-1", "facebook"} {
			for _, end := range ends {
				for _, post := range []string{"", " hoje", "/promo", ".", "!", ".br", "?x=1"} {
					s := pre + label + "." + end + post
					if oldLink.MatchString(s) && !HasLink(s) {
						t.Errorf("%q: a antiga recusava e a nova deixa passar", s)
					}
					n++
				}
			}
		}
	}
	if n < 1000 {
		t.Fatalf("poucos casos: %d", n)
	}
}

func TestValidToken(t *testing.T) {
	for _, bad := range []string{"", "abc", strings.Repeat("g", 32), strings.Repeat("A", 32), strings.Repeat("a", 33), "../" + strings.Repeat("a", 29)} {
		if ValidToken(bad) {
			t.Errorf("%q não é token", bad)
		}
	}
}
