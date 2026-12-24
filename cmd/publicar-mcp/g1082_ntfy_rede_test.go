package main

import (
	"bytes"
	"errors"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"opdeals/internal/publishq"
)

// G1082: quando a rede cai, o erro do Go traz o endereço do ntfy, e o tópico é o
// segredo do aviso. O erro passa a dizer só "sem conexão com o ntfy", no erro e no log.

const (
	g1082Topic = "collecta-g1082-topico-secreto"
	g1082Host  = "ntfy.invalid"
)

type g1082Net struct {
	mu    sync.Mutex
	calls int
}

func (n *g1082Net) RoundTrip(r *http.Request) (*http.Response, error) {
	n.mu.Lock()
	n.calls++
	n.mu.Unlock()
	if r.URL.Host != g1082Host {
		return nil, errors.New("o teste só fala com o ntfy de mentira")
	}
	return nil, errors.New("dial tcp: lookup " + g1082Host + "/" + g1082Topic + ": rede fora")
}

func (n *g1082Net) count() int {
	n.mu.Lock()
	defer n.mu.Unlock()
	return n.calls
}

func g1082Leaks(s string) bool {
	return strings.Contains(s, g1082Topic) || strings.Contains(s, g1082Host)
}

func g1082App(t *testing.T) (*app, *g1082Net, *bytes.Buffer) {
	t.Helper()
	var buf bytes.Buffer
	prev, flags := log.Writer(), log.Flags()
	log.SetOutput(&buf)
	t.Cleanup(func() { log.SetOutput(prev); log.SetFlags(flags) })
	net := &g1082Net{}
	cfg := config{NtfyURL: "https://" + g1082Host + "/" + g1082Topic, DataDir: t.TempDir()}
	now := time.Date(2026, 12, 24, 10, 0, 0, 0, saoPaulo)
	return newApp(cfg, &http.Client{Transport: net}, func() time.Time { return now }), net, &buf
}

func g1082ReadLog(t *testing.T, a *app, name string) string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(a.cfg.DataDir, name))
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	return string(data)
}

// Nenhum arquivo da pasta de dados pode guardar o endereço.
func g1082Files(t *testing.T, dir string) {
	t.Helper()
	_ = filepath.Walk(dir, func(path string, info os.FileInfo, err error) error {
		if err != nil || info.IsDir() {
			return nil
		}
		if data, _ := os.ReadFile(path); g1082Leaks(string(data)) {
			t.Errorf("%s guarda o endereço do ntfy: %q", filepath.Base(path), data)
		}
		return nil
	})
}

func TestG1082PushSemRedeNaoMostraOTopico(t *testing.T) {
	a, net, logs := g1082App(t)
	err := a.push(t.Context(), map[string]string{"Title": "teste"}, strings.NewReader("corpo"))
	if err == nil {
		t.Fatal("sem rede o aviso devia falhar")
	}
	if got := err.Error(); got != "sem conexão com o ntfy" {
		t.Fatalf("erro = %q", got)
	}
	if g1082Leaks(logs.String()) {
		t.Fatalf("o log guarda o endereço: %q", logs)
	}
	if n := net.count(); n != 1 {
		t.Fatalf("tentativas = %d, quero 1", n)
	}
}

func TestG1082AvisoDoTikTokSemRedeNaoVaiAoLog(t *testing.T) {
	a, net, logs := g1082App(t)
	it := publishq.Item{ID: "tt1", Channel: "tiktok", Format: "video", Caption: "legenda", Files: []publishq.File{{Path: filepath.Join(t.TempDir(), "nao-existe.png")}}}
	if a.tellOwner(t.Context(), it) {
		t.Fatal("sem prévia e sem rede não pode dizer que a prévia foi")
	}
	line := g1082ReadLog(t, a, "publicacoes.log")
	if !strings.Contains(line, "aviso do TikTok tt1 não chegou: sem conexão com o ntfy") {
		t.Fatalf("linha do log = %q", line)
	}
	if g1082Leaks(logs.String()) {
		t.Fatalf("o log do processo guarda o endereço: %q", logs)
	}
	g1082Files(t, a.cfg.DataDir)
	// Sem prévia no disco, só o envio sem anexo: 1 tentativa.
	if n := net.count(); n != 1 {
		t.Fatalf("tentativas = %d, quero 1", n)
	}
}

func TestG1082ComPreviaSoOReenvioQueJaExistia(t *testing.T) {
	a, net, _ := g1082App(t)
	img := filepath.Join(t.TempDir(), "post.png")
	if err := os.WriteFile(img, []byte("png de mentira"), 0o644); err != nil {
		t.Fatal(err)
	}
	it := publishq.Item{ID: "tt2", Channel: "tiktok", Format: "video", Caption: "legenda", Files: []publishq.File{{Path: img}}}
	a.tellOwner(t.Context(), it)
	line := g1082ReadLog(t, a, "publicacoes.log")
	if !strings.Contains(line, "não chegou: sem conexão com o ntfy") {
		t.Fatalf("linha do log = %q", line)
	}
	g1082Files(t, a.cfg.DataDir)
	// Com prévia: o anexo e o envio sem a prévia (tools.go, já existia). Nada a mais.
	if n := net.count(); n != 2 {
		t.Fatalf("tentativas = %d, quero 2", n)
	}
}

func TestG1082AvisoDoExecutorSemRedeNaoVaiAoLog(t *testing.T) {
	a, net, logs := g1082App(t)
	ex := newExecutor(a, metaConfig{}, &http.Client{Transport: net})
	ex.notify(t.Context(), "Teste no ar", "default", "rocket", "texto")
	line := g1082ReadLog(t, a, "anuncios.log")
	if !strings.Contains(line, "aviso não chegou: sem conexão com o ntfy") {
		t.Fatalf("linha do log = %q", line)
	}
	if g1082Leaks(logs.String()) {
		t.Fatalf("o log do processo guarda o endereço: %q", logs)
	}
	g1082Files(t, a.cfg.DataDir)
	if n := net.count(); n != 1 {
		t.Fatalf("tentativas = %d, quero 1", n)
	}
}

// G1082: um NtfyURL malformado faz o http.NewRequestWithContext falhar, e o erro de
// URL do Go traz o endereço inteiro. O erro passa a ser fixo, e nada sai.
func TestG1082EnderecoMalformadoNaoMostraOTopico(t *testing.T) {
	a, net, logs := g1082App(t)
	a.cfg.NtfyURL = "https://" + g1082Host + ":porta/" + g1082Topic

	err := a.push(t.Context(), map[string]string{"Title": "teste"}, strings.NewReader("corpo"))
	if err == nil {
		t.Fatal("com endereço malformado o aviso devia falhar")
	}
	if got := err.Error(); got != "endereço do ntfy inválido" {
		t.Fatalf("erro = %q", got)
	}

	it := publishq.Item{ID: "tt3", Channel: "tiktok", Format: "video", Caption: "legenda", Files: []publishq.File{{Path: filepath.Join(t.TempDir(), "nao-existe.png")}}}
	if a.tellOwner(t.Context(), it) {
		t.Fatal("com endereço malformado não pode dizer que a prévia foi")
	}
	line := g1082ReadLog(t, a, "publicacoes.log")
	if !strings.Contains(line, "aviso do TikTok tt3 não chegou: endereço do ntfy inválido") {
		t.Fatalf("linha do log = %q", line)
	}
	if g1082Leaks(logs.String()) {
		t.Fatalf("o log do processo guarda o endereço: %q", logs)
	}
	g1082Files(t, a.cfg.DataDir)
	if n := net.count(); n != 0 {
		t.Fatalf("envios = %d, quero 0", n)
	}
}
