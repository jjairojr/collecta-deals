package main

import (
	"bytes"
	"errors"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

// G1082: quando a rede cai, o erro do Go traz o endereço do ntfy, e o tópico é o
// segredo do aviso. O erro passa a dizer só "sem conexão com o ntfy".

const (
	g1082Topic = "collecta-g1082-topico-secreto"
	g1082Host  = "ntfy.invalid"
)

// g1082Net derruba só o ntfy; o resto (o painel de mentira) segue pelo transporte normal.
type g1082Net struct {
	mu    sync.Mutex
	calls int
}

func (n *g1082Net) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.URL.Host == g1082Host {
		n.mu.Lock()
		n.calls++
		n.mu.Unlock()
		return nil, errors.New("dial tcp: lookup " + g1082Host + "/" + g1082Topic + ": rede fora")
	}
	return http.DefaultTransport.RoundTrip(r)
}

func (n *g1082Net) count() int {
	n.mu.Lock()
	defer n.mu.Unlock()
	return n.calls
}

func g1082Leaks(s string) bool {
	return strings.Contains(s, g1082Topic) || strings.Contains(s, g1082Host)
}

func g1082Log(t *testing.T) *bytes.Buffer {
	t.Helper()
	var buf bytes.Buffer
	prev, flags := log.Writer(), log.Flags()
	log.SetOutput(&buf)
	t.Cleanup(func() { log.SetOutput(prev); log.SetFlags(flags) })
	return &buf
}

// Nenhum arquivo da pasta de dados (relatório, runs.log) pode guardar o endereço.
func g1082Files(t *testing.T, dir string) {
	t.Helper()
	_ = filepath.Walk(dir, func(path string, info os.FileInfo, err error) error {
		if err != nil || info.IsDir() {
			return nil
		}
		data, _ := os.ReadFile(path)
		if g1082Leaks(string(data)) {
			t.Errorf("%s guarda o endereço do ntfy: %q", filepath.Base(path), data)
		}
		return nil
	})
}

func TestG1082NotifySemRedeNaoMostraOTopico(t *testing.T) {
	f := newFixture(t)
	net := &g1082Net{}
	f.app.client = &http.Client{Transport: net}
	f.app.cfg.NtfyURL = "https://" + g1082Host + "/" + g1082Topic
	logs := g1082Log(t)

	err := f.app.notify(t.Context(), "Baixa de vendas", "1 baixa", "default")
	if err == nil {
		t.Fatal("sem rede o aviso devia falhar")
	}
	if got, want := err.Error(), "não consegui avisar o dono: sem conexão com o ntfy"; got != want {
		t.Fatalf("erro = %q, quero %q", got, want)
	}
	if g1082Leaks(err.Error()) || g1082Leaks(logs.String()) {
		t.Fatalf("o endereço do ntfy vazou: erro %q, log %q", err, logs)
	}
	if n := net.count(); n != 1 {
		t.Fatalf("tentativas ao ntfy = %d, quero 1 (sem reenvio)", n)
	}
}

func TestG1082RelatorioSemRedeNaoMostraOTopico(t *testing.T) {
	f := newFixture(t)
	net := &g1082Net{}
	f.app.client = &http.Client{Transport: net}
	f.app.cfg.NtfyURL = "https://" + g1082Host + "/" + g1082Topic
	logs := g1082Log(t)

	out, errText := callTool[reportOutput](t, f, "relatorio", map[string]any{"resumo": "1 baixa", "corpo": ""})
	if errText != "não consegui avisar o dono: sem conexão com o ntfy" {
		t.Fatalf("erro da ferramenta = %q", errText)
	}
	if out.Enviado {
		t.Fatal("sem rede o relatório não pode dizer enviado")
	}
	if g1082Leaks(logs.String()) {
		t.Fatalf("o log guarda o endereço do ntfy: %q", logs)
	}
	g1082Files(t, f.dir)
	if n := net.count(); n != 1 {
		t.Fatalf("tentativas ao ntfy = %d, quero 1 (sem reenvio)", n)
	}
	if len(f.pushed()) != 0 {
		t.Fatal("o ntfy de mentira da fixture não devia receber nada")
	}
}

func TestG1082RecusaDoNtfyDizSoONumero(t *testing.T) {
	f := newFixture(t)
	var mu sync.Mutex
	var calls int
	var gotTitle, gotBody, gotPath string
	refuse := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		buf := new(bytes.Buffer)
		_, _ = buf.ReadFrom(r.Body)
		mu.Lock()
		calls++
		gotTitle, gotBody, gotPath = r.Header.Get("Title"), buf.String(), r.URL.Path
		mu.Unlock()
		http.Error(w, "limite de "+g1082Topic, http.StatusTooManyRequests)
	}))
	t.Cleanup(refuse.Close)
	f.app.cfg.NtfyURL = refuse.URL + "/" + g1082Topic
	logs := g1082Log(t)

	out, errText := callTool[reportOutput](t, f, "relatorio", map[string]any{"resumo": "1 baixa", "corpo": ""})
	if errText != "não consegui avisar o dono: ntfy respondeu 429" {
		t.Fatalf("erro da ferramenta = %q", errText)
	}
	if out.Enviado {
		t.Fatal("recusado, o relatório não pode dizer enviado")
	}
	if strings.Contains(errText, g1082Topic) || strings.Contains(logs.String(), g1082Topic) {
		t.Fatalf("o tópico vazou: erro %q, log %q", errText, logs)
	}
	g1082Files(t, f.dir)
	mu.Lock()
	defer mu.Unlock()
	if calls != 1 {
		t.Fatalf("tentativas ao ntfy = %d, quero 1 (sem reenvio)", calls)
	}
	// O tópico e o corpo seguem os de sempre.
	if gotPath != "/"+g1082Topic || gotTitle != "Baixa de vendas" || gotBody != "1 baixa" {
		t.Fatalf("envio mudou: caminho %q, título %q, corpo %q", gotPath, gotTitle, gotBody)
	}
}

// G1082: um NtfyURL malformado faz o http.NewRequestWithContext falhar, e o erro de
// URL do Go traz o endereço inteiro. O erro passa a ser fixo, e nada sai.
func TestG1082EnderecoMalformadoNaoMostraOTopico(t *testing.T) {
	f := newFixture(t)
	net := &g1082Net{}
	f.app.client = &http.Client{Transport: net}
	f.app.cfg.NtfyURL = "https://" + g1082Host + ":porta/" + g1082Topic
	logs := g1082Log(t)
	const want = "não consegui avisar o dono: endereço do ntfy inválido"

	err := f.app.notify(t.Context(), "Baixa de vendas", "1 baixa", "default")
	if err == nil {
		t.Fatal("com endereço malformado o aviso devia falhar")
	}
	if got := err.Error(); got != want {
		t.Fatalf("erro = %q, quero %q", got, want)
	}

	out, errText := callTool[reportOutput](t, f, "relatorio", map[string]any{"resumo": "1 baixa", "corpo": ""})
	if errText != want {
		t.Fatalf("erro da ferramenta = %q", errText)
	}
	if out.Enviado {
		t.Fatal("com endereço malformado o relatório não pode dizer enviado")
	}
	if g1082Leaks(logs.String()) {
		t.Fatalf("o log guarda o endereço do ntfy: %q", logs)
	}
	g1082Files(t, f.dir)
	if n := net.count(); n != 0 {
		t.Fatalf("envios ao ntfy = %d, quero 0", n)
	}
	if len(f.pushed()) != 0 {
		t.Fatal("o ntfy de mentira da fixture não devia receber nada")
	}
}
