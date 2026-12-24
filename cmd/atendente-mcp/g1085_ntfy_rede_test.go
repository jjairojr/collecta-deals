package main

import (
	"bytes"
	"errors"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

// G1085: o erro cru do Go traz o endereço do ntfy, e o tópico é o segredo do aviso.
// O notify passa a responder só "endereço do ntfy inválido" ou "sem conexão com o ntfy".

const (
	g1085Topic = "collecta-g1085-topico-secreto"
	g1085Host  = "ntfy.invalid"

	g1085Malformed = "não consegui avisar o dono: endereço do ntfy inválido"
	g1085Offline   = "não consegui avisar o dono: sem conexão com o ntfy"
)

// g1085Net conta toda ida ao ntfy e derruba a rede dele, com o endereço no erro, como o Go faz.
type g1085Net struct {
	mu    sync.Mutex
	calls int
}

func (n *g1085Net) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.URL.Hostname() == g1085Host {
		n.mu.Lock()
		n.calls++
		n.mu.Unlock()
		return nil, errors.New("dial tcp: lookup " + g1085Host + "/" + g1085Topic + ": rede fora")
	}
	return http.DefaultTransport.RoundTrip(r)
}

func (n *g1085Net) count() int {
	n.mu.Lock()
	defer n.mu.Unlock()
	return n.calls
}

func g1085Leaks(s string) bool {
	return strings.Contains(s, g1085Topic) || strings.Contains(s, g1085Host)
}

func g1085Log(t *testing.T) *bytes.Buffer {
	t.Helper()
	var buf bytes.Buffer
	prev, flags := log.Writer(), log.Flags()
	log.SetOutput(&buf)
	t.Cleanup(func() { log.SetOutput(prev); log.SetFlags(flags) })
	return &buf
}

// Nenhum arquivo da pasta de dados (histórico, consentimentos) pode guardar o endereço.
func g1085Files(t *testing.T, dir string) {
	t.Helper()
	_ = filepath.Walk(dir, func(path string, info os.FileInfo, err error) error {
		if err != nil || info.IsDir() {
			return nil
		}
		data, _ := os.ReadFile(path)
		if g1085Leaks(string(data)) {
			t.Errorf("%s guarda o endereço do ntfy: %q", filepath.Base(path), data)
		}
		return nil
	})
}

// g1085Run chama as 2 ferramentas que avisam o dono e confere o erro de cada uma.
func g1085Run(t *testing.T, ntfyURL, want string, wantCalls int) {
	t.Helper()
	f := newFixture(t, modeDraft)
	net := &g1085Net{}
	f.app.client = &http.Client{Transport: net}
	f.app.cfg.NtfyURL = ntfyURL
	logs := g1085Log(t)

	if err := f.app.notify(t.Context(), "Atendente: assumir conversa", "corpo", "high"); err == nil || err.Error() != want {
		t.Fatalf("notify: erro %v, quero %q", err, want)
	}
	out, errText := callTool[handoffOutput](t, f, "chamar_humano", map[string]string{"nome": "Ana", "telefone": "62999990000", "motivo": "quer falar com alguém", "resumo": "troca"})
	if errText != want || out.OK {
		t.Fatalf("chamar_humano: erro %q ok=%v, quero %q", errText, out.OK, want)
	}
	draft, errText := callTool[authorizeOutput](t, f, "autorizar_envio", map[string]string{"telefone": "62999990000", "texto": "Oi, tudo bem?", "tipo": "conversa"})
	if errText != want || draft.Enviar {
		t.Fatalf("autorizar_envio no rascunho: erro %q enviar=%v, quero %q", errText, draft.Enviar, want)
	}

	if g1085Leaks(logs.String()) {
		t.Errorf("o log leva o endereço do ntfy: %q", logs.String())
	}
	g1085Files(t, f.app.cfg.DataDir)
	if got := net.count(); got != wantCalls {
		t.Errorf("idas ao ntfy: %d, quero %d", got, wantCalls)
	}
	if got := f.pushed(); len(got) != 0 {
		t.Errorf("o ntfy de teste recebeu %d avisos, quero 0", len(got))
	}
}

func TestG1085SemRedeNaoMostraOTopico(t *testing.T) {
	// 3 tentativas (notify direto e as 2 ferramentas), nenhuma chega.
	g1085Run(t, "https://"+g1085Host+"/"+g1085Topic, g1085Offline, 3)
}

func TestG1085EnderecoMalformadoNaoMostraOTopico(t *testing.T) {
	// A porta inválida derruba o pedido antes da rede: 0 idas.
	g1085Run(t, "https://"+g1085Host+":porta/"+g1085Topic, g1085Malformed, 0)
}

// g1085Reply responde pelo ntfy de mentira e guarda o que chegou, sem rede de verdade.
type g1085Reply struct {
	mu     sync.Mutex
	status int
	urls   []string
	bodies []string
}

func (n *g1085Reply) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.URL.Hostname() != g1085Host {
		return http.DefaultTransport.RoundTrip(r)
	}
	body, _ := io.ReadAll(r.Body)
	n.mu.Lock()
	n.urls = append(n.urls, r.Method+" "+r.URL.String())
	n.bodies = append(n.bodies, r.Header.Get("Title")+"|"+r.Header.Get("Priority")+"|"+string(body))
	n.mu.Unlock()
	return &http.Response{StatusCode: n.status, Body: io.NopCloser(strings.NewReader("")), Header: http.Header{}, Request: r}, nil
}

// O aviso que chega segue igual: o mesmo endereço, o mesmo título e o mesmo corpo.
func TestG1085AvisoQueChegaNaoMuda(t *testing.T) {
	f := newFixture(t, modeDraft)
	net := &g1085Reply{status: http.StatusOK}
	f.app.client = &http.Client{Transport: net}
	f.app.cfg.NtfyURL = "https://" + g1085Host + "/" + g1085Topic
	out, errText := callTool[handoffOutput](t, f, "chamar_humano", map[string]string{"nome": "Ana", "telefone": "62999990000", "motivo": "quer falar com alguém", "resumo": "troca"})
	if errText != "" || !out.OK {
		t.Fatalf("chamar_humano: erro %q ok=%v", errText, out.OK)
	}
	wantURL := []string{"POST https://" + g1085Host + "/" + g1085Topic}
	wantBody := []string{"Atendente: assumir conversa|high|Ana 62999990000: quer falar com alguém\ntroca"}
	if strings.Join(net.urls, ";") != strings.Join(wantURL, ";") || strings.Join(net.bodies, ";") != strings.Join(wantBody, ";") {
		t.Fatalf("aviso: %q %q, quero %q %q", net.urls, net.bodies, wantURL, wantBody)
	}
}

// A recusa do ntfy continua com o código, e também sem o endereço.
func TestG1085RecusaNaoMostraOTopico(t *testing.T) {
	f := newFixture(t, modeDraft)
	net := &g1085Reply{status: http.StatusServiceUnavailable}
	f.app.client = &http.Client{Transport: net}
	f.app.cfg.NtfyURL = "https://" + g1085Host + "/" + g1085Topic
	logs := g1085Log(t)
	_, errText := callTool[handoffOutput](t, f, "chamar_humano", map[string]string{"telefone": "62999990000", "motivo": "quer falar com alguém", "resumo": "troca"})
	if want := "não consegui avisar o dono: ntfy respondeu 503"; errText != want {
		t.Fatalf("erro %q, quero %q", errText, want)
	}
	if g1085Leaks(logs.String()) {
		t.Errorf("o log leva o endereço do ntfy: %q", logs.String())
	}
	g1085Files(t, f.app.cfg.DataDir)
	if len(net.urls) != 1 {
		t.Errorf("idas ao ntfy: %d, quero 1 (sem reenvio)", len(net.urls))
	}
}
