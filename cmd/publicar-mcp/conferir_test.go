package main

import (
	"context"
	"encoding/json"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"opdeals/internal/adtestq"
)

// recorder anota cada chamada que o Publicador faz (painel, ntfy, Meta, site).
type recorder struct {
	mu    sync.Mutex
	calls []string
}

func (r *recorder) RoundTrip(req *http.Request) (*http.Response, error) {
	r.mu.Lock()
	r.calls = append(r.calls, req.Method+" "+req.URL.Path)
	r.mu.Unlock()
	return http.DefaultTransport.RoundTrip(req)
}

func (f *fixture) record() *recorder {
	r := &recorder{}
	f.app.client = &http.Client{Transport: r}
	return r
}

// tree é tudo o que existe nas pastas do Publicador, com o conteúdo.
func tree(t *testing.T, f *fixture) string {
	t.Helper()
	var out []string
	_ = filepath.WalkDir(filepath.Dir(f.data), func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		line := p
		if !d.IsDir() {
			data, _ := os.ReadFile(p)
			line += "=" + string(data)
		}
		out = append(out, line)
		return nil
	})
	sort.Strings(out)
	return strings.Join(out, "\n")
}

func kitArgs(f *fixture, t *testing.T, budget int) map[string]any {
	args := proposeArgs(f.creatives(t)[1:], budget)
	args["objetivo"], args["publico"], args["evento"] = "vendas", "aberto", "checkout"
	args["link"] = "https://www.collectatcg.com.br/selado/pokemon-30th-booster-jp?kit=10&utm=x"
	args["criativos"].([]map[string]any)[1]["link"] = "https://collectatcg.com.br/selado/pokemon-30th-jap-booster-box"
	return args
}

// Não cria, não aprova, não avisa, não grava: só leituras, e as pastas ficam iguais.
func TestCheckToolWritesNothing(t *testing.T) {
	f, meta, _ := newAdFixture(t)
	db := newChatDB(t, f)
	gravaLote(t, f, db, lotePhrase)
	args := kitArgs(f, t, 150)
	tmp := t.TempDir()
	t.Setenv("TMPDIR", tmp)
	before, r := tree(t, f), f.record()
	out, errText := callTool[proposeOutput](t, f, "conferir_teste", args)
	if errText != "" {
		t.Fatal(errText)
	}
	for _, c := range r.calls {
		if !strings.HasPrefix(c, "GET ") {
			t.Errorf("chamada que escreve: %s", c)
		}
	}
	if len(r.calls) == 0 {
		t.Fatal("devia ler a sobra no painel")
	}
	if after := tree(t, f); after != before {
		t.Fatal("as pastas do Publicador mudaram")
	}
	if left, _ := os.ReadDir(tmp); len(left) != 0 {
		t.Fatalf("sobrou cópia temporária: %v", left)
	}
	if list, _ := f.ads.List(""); len(list) != 0 || len(f.pushed()) != 0 || len(meta.calls) != 0 {
		t.Fatalf("criou %d testes, %d avisos, %d chamadas ao Meta", len(list), len(f.pushed()), len(meta.calls))
	}
	if out.ID != "" || out.Codigo != "" || out.PeloLote || !out.SoConferido {
		t.Fatalf("saída = %+v", out)
	}
}

func TestCheckToolShowsWhatWouldGo(t *testing.T) {
	f, _, _ := newAdFixture(t)
	f.now = time.Date(2026, 11, 2, 10, 0, 0, 0, saoPaulo) // segunda: os dias do teste ficam todos nesta semana
	db := newChatDB(t, f)
	gravaLote(t, f, db, lotePhrase)
	args := kitArgs(f, t, 150)
	chk, errText := callTool[proposeOutput](t, f, "conferir_teste", args)
	if errText != "" {
		t.Fatal(errText)
	}
	const kit = "https://www.collectatcg.com.br/selado/pokemon-30th-booster-jp?kit=10"
	if chk.Objetivo != "vendas" || chk.Publico != "aberto" || chk.Evento != "checkout" || chk.Link != kit || chk.Verba != "R$ 150,00 em 4 dias" || chk.SobraSemana != "R$ 750,00" {
		t.Fatalf("conferência = %+v", chk)
	}
	if len(chk.Criativos) != 2 || chk.Criativos[0].Link != kit || chk.Criativos[1].Link != "https://www.collectatcg.com.br/selado/pokemon-30th-jap-booster-box" || chk.Criativos[0].Tipo != "video" || chk.Criativos[1].Tipo != "imagem" {
		t.Fatalf("criativos = %+v", chk.Criativos)
	}
	if chk.SubiriaPeloLote == nil || !*chk.SubiriaPeloLote || chk.ForaDoLote != "" {
		t.Fatalf("lote = %v %q", chk.SubiriaPeloLote, chk.ForaDoLote)
	}
	// A proposta de verdade devolve o mesmo e guarda o mesmo.
	real, errText := callTool[proposeOutput](t, f, "propor_teste", args)
	if errText != "" || !real.PeloLote || real.SoConferido || real.SubiriaPeloLote != nil || real.ID == "" {
		t.Fatalf("proposta = %+v %s", real, errText)
	}
	if real.Objetivo != chk.Objetivo || real.Publico != chk.Publico || real.Evento != chk.Evento || real.Link != chk.Link || real.Verba != chk.Verba || real.SobraSemana != chk.SobraSemana || len(real.Criativos) != 2 || real.Criativos[0] != chk.Criativos[0] || real.Criativos[1] != chk.Criativos[1] {
		t.Fatalf("a proposta diverge da conferência: %+v", real)
	}
	list, _ := f.ads.List("")
	if len(list) != 1 || list[0].Link != kit || list[0].Event != "checkout" || list[0].Creatives[1].Link != chk.Criativos[1].Link {
		t.Fatalf("painel = %+v", list)
	}
}

// Sem evento, a conferência diz "compra"; fora de vendas não há evento.
func TestCheckToolEventAndDestination(t *testing.T) {
	f, _, _ := newAdFixture(t)
	args := kitArgs(f, t, 100)
	delete(args, "evento")
	if out, e := callTool[proposeOutput](t, f, "conferir_teste", args); e != "" || out.Evento != "compra" {
		t.Fatalf("sem evento = %q %s", out.Evento, e)
	}
	for objective, dest := range map[string]string{"seguidores": "perfil do Instagram", "mensagens": "WhatsApp da loja"} {
		a := proposeArgs(f.creatives(t), 100)
		a["objetivo"] = objective
		out, e := callTool[proposeOutput](t, f, "conferir_teste", a)
		if e != "" || out.Evento != "" || out.Link != "" || out.Criativos[0].Link != dest || *out.SubiriaPeloLote || !strings.Contains(out.ForaDoLote, "chat está desligada") {
			t.Fatalf("%s = %+v %s", objective, out, e)
		}
	}
}

// A resposta do lote na conferência é a que a proposta de verdade tem em seguida.
func TestCheckToolAgreesWithTheRealLote(t *testing.T) {
	cases := map[string]struct {
		phrase, objective string
		before            []int
		budget            int
		fits              bool
		why               string
	}{
		"cabe":                {lotePhrase, "seguidores", nil, 300, true, ""},
		"passa da verba":      {strings.Replace(lotePhrase, "R$ 900", "R$ 200", 1), "seguidores", []int{150}, 100, false, "passa do lote"},
		"três ao mesmo tempo": {lotePhrase, "seguidores", []int{100, 100, 100}, 50, false, "3 testes"},
		"mensagens":           {lotePhrase, "mensagens", nil, 100, false, "verba própria"},
		"sem lote":            {"", "seguidores", nil, 100, false, "não há lote"},
	}
	for name, c := range cases {
		f, _, _ := newAdFixture(t)
		db := newChatDB(t, f)
		if c.phrase != "" {
			gravaLote(t, f, db, c.phrase)
		}
		for _, b := range c.before {
			if out, e := callTool[proposeOutput](t, f, "propor_teste", proposeArgs(f.creatives(t), b)); e != "" || !out.PeloLote {
				t.Fatalf("%s: preparo: %+v %s", name, out, e)
			}
		}
		args := proposeArgs(f.creatives(t), c.budget)
		args["objetivo"] = c.objective
		chk, e := callTool[proposeOutput](t, f, "conferir_teste", args)
		if e != "" || *chk.SubiriaPeloLote != c.fits || !strings.Contains(chk.ForaDoLote, c.why) {
			t.Errorf("%s: conferência = %v %q %s", name, *chk.SubiriaPeloLote, chk.ForaDoLote, e)
		}
		real, e := callTool[proposeOutput](t, f, "propor_teste", args)
		if e != "" || real.PeloLote != c.fits {
			t.Errorf("%s: proposta pelo lote = %v %s", name, real.PeloLote, e)
		}
	}
}

// Conferir recusa o mesmo que propor, com a mesma mensagem.
func TestCheckToolRefusesTheSame(t *testing.T) {
	for name, change := range map[string]func(map[string]any, []map[string]any){
		"objetivo":       func(a map[string]any, _ []map[string]any) { a["objetivo"] = "alcance" },
		"público":        func(a map[string]any, _ []map[string]any) { a["publico"] = "mundo" },
		"público sem id": func(a map[string]any, _ []map[string]any) { a["publico"] = "semelhante" },
		"verba":          func(a map[string]any, _ []map[string]any) { a["verba_reais"] = 451 },
		"dias":           func(a map[string]any, _ []map[string]any) { a["dias"] = 8 },
		"um criativo":    func(a map[string]any, cs []map[string]any) { a["criativos"] = cs[:1] },
		"motivo":         func(a map[string]any, _ []map[string]any) { a["motivo"] = "" },
		"evento":         func(a map[string]any, _ []map[string]any) { a["evento"] = "lead" },
		"link fora":      func(a map[string]any, _ []map[string]any) { a["link"] = "https://exemplo.com/x" },
		"página 404":     func(a map[string]any, _ []map[string]any) { a["link"] = "https://www.collectatcg.com.br/nao-existe" },
		"link criativo":  func(_ map[string]any, cs []map[string]any) { cs[0]["link"] = "https://exemplo.com/x" },
		"travessão":      func(_ map[string]any, cs []map[string]any) { cs[0]["texto"] = "a — b" },
		"arquivo":        func(_ map[string]any, cs []map[string]any) { cs[0]["arquivo"] = "/etc/hosts" },
		"gancho":         func(_ map[string]any, cs []map[string]any) { cs[0]["gancho"] = "" },
	} {
		f, _, _ := newAdFixture(t)
		f.app.cfg.AdsEnv = filepath.Join(t.TempDir(), "nao-existe.env")
		args := kitArgs(f, t, 100)
		change(args, args["criativos"].([]map[string]any))
		_, checked := callTool[proposeOutput](t, f, "conferir_teste", args)
		_, real := callTool[proposeOutput](t, f, "propor_teste", args)
		if real == "" || checked != real {
			t.Errorf("%s: conferir %q, propor %q", name, checked, real)
		}
	}
	// Sem sobra na semana também recusa.
	f, _, _ := newAdFixture(t)
	f.now = time.Date(2026, 11, 2, 10, 0, 0, 0, saoPaulo) // segunda: os dias do teste ficam todos nesta semana
	for _, b := range []int{300, 300, 250} {
		_, _ = callTool[proposeOutput](t, f, "propor_teste", proposeArgs(f.creatives(t), b))
	}
	if _, e := callTool[proposeOutput](t, f, "conferir_teste", proposeArgs(f.creatives(t), 60)); !strings.Contains(e, "cabem só R$ 50,00") {
		t.Fatalf("sobra: %q", e)
	}
	if list, _ := f.ads.List(adtestq.StatusPending); len(list) != 3 {
		t.Fatalf("a conferência não cria: %d", len(list))
	}
}

// Ferramenta à parte: a propor_teste não ganha campo que, cortado, viraria proposta.
func TestCheckIsASeparateTool(t *testing.T) {
	f, _, _ := newAdFixture(t)
	res, err := f.session.ListTools(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	schemas := map[string]string{}
	for _, tool := range res.Tools {
		data, _ := json.Marshal(tool.InputSchema)
		schemas[tool.Name] = string(data)
		if tool.Name == "conferir_teste" && (tool.Annotations == nil || !tool.Annotations.ReadOnlyHint) {
			t.Error("conferir_teste precisa dizer que é só leitura")
		}
	}
	if schemas["propor_teste"] == "" || schemas["propor_teste"] != schemas["conferir_teste"] || strings.Contains(schemas["propor_teste"], "conferir") {
		t.Fatal("as duas aceitam os mesmos campos, e nenhum é de conferência")
	}
	args := proposeArgs(f.creatives(t), 100)
	args["so_conferir"] = true
	if _, err := f.session.CallTool(context.Background(), &mcp.CallToolParams{Name: "propor_teste", Arguments: args}); err == nil {
		t.Fatal("campo desconhecido devia ser recusado")
	}
	if list, _ := f.ads.List(""); len(list) != 0 {
		t.Fatal("nada podia ser criado")
	}
}
