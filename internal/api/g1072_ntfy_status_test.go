package api

import (
	"bufio"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// G1072: o ntfy recusou o aviso ao dono (status fora de 2xx). Agora vai para o log só o
// número, sem o tópico, sem o texto do aviso e sem dado do comprador, e o aviso não é
// reenviado. Tudo com tópico e cliente inventados; nada sai para a rede.

const g1072Topic = "topico-g1072-inventado"

// g1072Body avisa quando o corpo da resposta é fechado.
type g1072Body struct {
	io.Reader
	closed chan struct{}
	once   sync.Once
}

func (b *g1072Body) Close() error {
	b.once.Do(func() { close(b.closed) })
	return nil
}

type g1072Ntfy struct {
	mu     sync.Mutex
	calls  int
	urls   []string
	bodies []*g1072Body
}

// g1072FakeNtfy faz o ntfy responder com o status pedido. O corpo da resposta repete o
// texto do aviso e o tópico, como um servidor que ecoa o pedido, para provar que nada
// disso chega ao log.
func g1072FakeNtfy(t *testing.T, status int) *g1072Ntfy {
	t.Helper()
	n := &g1072Ntfy{}
	old := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = old })
	http.DefaultTransport = roundTrip(func(r *http.Request) (*http.Response, error) {
		sent, _ := io.ReadAll(r.Body)
		body := &g1072Body{Reader: strings.NewReader(string(sent) + " " + r.URL.String()), closed: make(chan struct{})}
		n.mu.Lock()
		n.calls++
		n.urls = append(n.urls, r.URL.String())
		n.bodies = append(n.bodies, body)
		n.mu.Unlock()
		return &http.Response{StatusCode: status, Header: http.Header{}, Body: body, Request: r}, nil
	})
	return n
}

func (n *g1072Ntfy) count() int {
	n.mu.Lock()
	defer n.mu.Unlock()
	return n.calls
}

// g1072Clean confere se um texto tem o tópico ou dado da cliente inventada.
func g1072Clean(t *testing.T, where, text string) {
	t.Helper()
	noClientData(t, where, text)
	if strings.Contains(text, g1072Topic) || strings.Contains(text, "ntfy.sh/") {
		t.Errorf("%s tem o tópico: %s", where, text)
	}
}

func TestG1072NtfyRefusalReturnsOnlyTheStatus(t *testing.T) {
	for _, status := range []int{199, 300, 304, 400, 401, 404, 413, 429, 500, 502, 503} {
		n := g1072FakeNtfy(t, status)
		err := sendNtfy(g1072Topic, "Pós-venda: aprovar oferta", clientText)
		if err == nil {
			t.Errorf("status %d: sem erro", status)
			continue
		}
		if want := "respondeu " + strconv.Itoa(status); err.Error() != want {
			t.Errorf("status %d: err = %q; quero %q", status, err, want)
		}
		g1072Clean(t, "erro do status", err.Error())
		if n.count() != 1 {
			t.Errorf("status %d: %d envios; quero 1, sem reenviar", status, n.count())
		}
	}
}

func TestG1072NtfyAcceptedStaysQuiet(t *testing.T) {
	for _, status := range []int{200, 201, 202, 204, 299} {
		n := g1072FakeNtfy(t, status)
		if err := sendNtfy(g1072Topic, "Pós-venda: aprovar oferta", clientText); err != nil {
			t.Errorf("status %d: err = %v; quero nil", status, err)
		}
		if n.count() != 1 {
			t.Errorf("status %d: %d envios", status, n.count())
		}
	}
}

func TestG1072NtfyRefusalStillClosesTheAnswer(t *testing.T) {
	n := g1072FakeNtfy(t, http.StatusTooManyRequests)
	if err := sendNtfy(g1072Topic, "título", clientText); err == nil {
		t.Fatal("429 sem erro")
	}
	select {
	case <-n.bodies[0].closed:
	default:
		t.Fatal("a resposta recusada ficou aberta")
	}
}

func TestG1072NtfyRefusalStillGoesToTheTopic(t *testing.T) {
	n := g1072FakeNtfy(t, http.StatusInternalServerError)
	_ = sendNtfy(g1072Topic, "título", clientText)
	if len(n.urls) != 1 || n.urls[0] != "https://ntfy.sh/"+g1072Topic {
		t.Fatalf("endereços = %v", n.urls)
	}
}

// g1072FirstLogLine troca a saída padrão por um cano, roda run e espera a 1ª linha do log
// (até 3 s), porque o notify manda o aviso numa goroutine.
func g1072FirstLogLine(t *testing.T, run func()) string {
	t.Helper()
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	old := os.Stdout
	os.Stdout = w
	t.Cleanup(func() {
		os.Stdout = old
		_ = w.Close()
		_ = r.Close()
	})
	line := make(chan string, 1)
	go func() {
		s, _ := bufio.NewReader(r).ReadString('\n')
		line <- s
	}()
	run()
	select {
	case s := <-line:
		return s
	case <-time.After(3 * time.Second):
		t.Fatal("o log não veio em 3 s")
		return ""
	}
}

func TestG1072NotifyLogsTheRefusalWithoutBuyerData(t *testing.T) {
	for status, want := range map[int]string{
		http.StatusTooManyRequests:     "[POSVENDA] ntfy: respondeu 429\n",
		http.StatusInternalServerError: "[POSVENDA] ntfy: respondeu 500\n",
	} {
		f := postSaleServer(t)
		f.s.PostSale.NtfyTopic = g1072Topic
		n := g1072FakeNtfy(t, status)
		got := g1072FirstLogLine(t, func() {
			f.s.notify("Pós-venda: aprovar oferta", "Pedido #7 (Beatriz): "+clientText)
		})
		if got != want {
			t.Errorf("log = %q; quero %q", got, want)
		}
		g1072Clean(t, "log", got)
		// Espera um pouco para ver se alguém reenvia.
		time.Sleep(50 * time.Millisecond)
		if n.count() != 1 {
			t.Errorf("status %d: %d envios; quero 1", status, n.count())
		}
	}
}
