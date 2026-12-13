package main

import (
	"context"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"
)

// logLines guarda as linhas do log do desligamento.
type logLines struct {
	mu    sync.Mutex
	lines []string
}

func (l *logLines) printf(format string, args ...any) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.lines = append(l.lines, fmt.Sprintf(format, args...))
}

func (l *logLines) has(part string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	for _, line := range l.lines {
		if strings.Contains(line, part) {
			return true
		}
	}
	return false
}

// startServe sobe o serve numa porta livre e devolve o endereço e o resultado.
func startServe(t *testing.T, ctx context.Context, handler http.Handler, drain func(context.Context) error, grace time.Duration, log *logLines) (string, <-chan error) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	out := make(chan error, 1)
	go func() { out <- serve(ctx, newHTTPServer("", handler), ln, drain, grace, log.printf) }()
	return ln.Addr().String(), out
}

func waitDrain(release <-chan struct{}) func(context.Context) error {
	return func(ctx context.Context) error {
		select {
		case <-release:
			return nil
		case <-ctx.Done():
			return ctx.Err()
		}
	}
}

func noDrain(context.Context) error { return nil }

// Num deploy: o servidor para de aceitar conexões, termina a requisição em andamento,
// espera o trabalho em segundo plano e só então sai.
func TestServeFinishesInFlightWorkBeforeExiting(t *testing.T) {
	inHandler, releaseReq, releaseBG := make(chan struct{}), make(chan struct{}), make(chan struct{})
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(inHandler)
		<-releaseReq
		io.WriteString(w, "ok")
	})
	ctx, sigterm := context.WithCancel(context.Background())
	log := &logLines{}
	addr, done := startServe(t, ctx, handler, waitDrain(releaseBG), 5*time.Second, log)

	got := make(chan string, 1)
	go func() {
		resp, err := http.Get("http://" + addr + "/")
		if err != nil {
			got <- "erro: " + err.Error()
			return
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		got <- fmt.Sprintf("%d %s", resp.StatusCode, b)
	}()
	<-inHandler
	sigterm()

	// Não aceita conexão nova depois do sinal.
	deadline := time.Now().Add(2 * time.Second)
	for {
		c, err := net.DialTimeout("tcp", addr, 100*time.Millisecond)
		if err != nil {
			break
		}
		c.Close()
		if time.Now().After(deadline) {
			t.Fatal("continua aceitando conexão depois do SIGTERM")
		}
		time.Sleep(10 * time.Millisecond)
	}
	select {
	case err := <-done:
		t.Fatalf("saiu com a requisição em andamento: %v", err)
	case <-time.After(100 * time.Millisecond):
	}

	close(releaseReq)
	if r := <-got; r != "200 ok" {
		t.Fatalf("a requisição em andamento termina com resposta: %q", r)
	}
	select {
	case err := <-done:
		t.Fatalf("saiu antes do trabalho em segundo plano: %v", err)
	case <-time.After(100 * time.Millisecond):
	}

	close(releaseBG)
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("saída limpa devolve nil: %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("não saiu depois que tudo acabou")
	}
	if log.has("no fim do prazo") {
		t.Fatalf("nada venceu o prazo: %v", log.lines)
	}
}

// Mercado Pago travado: o trabalho em segundo plano não acaba, e o servidor sai no
// prazo, com a linha no log, em vez de esperar o SIGKILL.
func TestServeExitsAtTheDeadlineWhenBackgroundIsStuck(t *testing.T) {
	stuck := make(chan struct{})
	t.Cleanup(func() { close(stuck) })
	ctx, sigterm := context.WithCancel(context.Background())
	log := &logLines{}
	_, done := startServe(t, ctx, http.NotFoundHandler(), waitDrain(stuck), 200*time.Millisecond, log)
	time.Sleep(20 * time.Millisecond)
	start := time.Now()
	sigterm()
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("prazo vencido não é erro de saída: %v", err)
		}
		if took := time.Since(start); took < 200*time.Millisecond || took > 2*time.Second {
			t.Fatalf("sai no prazo, nem antes nem muito depois: %v", took)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("ficou preso no trabalho travado")
	}
	if !log.has("trabalho em segundo plano ainda em andamento no fim do prazo") {
		t.Fatalf("o prazo vencido fica no log: %v", log.lines)
	}
}

// Requisição travada também não segura a saída além do prazo.
func TestServeExitsAtTheDeadlineWhenARequestIsStuck(t *testing.T) {
	inHandler, stuck := make(chan struct{}), make(chan struct{})
	t.Cleanup(func() { close(stuck) })
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(inHandler)
		<-stuck
	})
	ctx, sigterm := context.WithCancel(context.Background())
	log := &logLines{}
	addr, done := startServe(t, ctx, handler, noDrain, 200*time.Millisecond, log)
	go func() {
		if resp, err := http.Get("http://" + addr + "/"); err == nil {
			resp.Body.Close()
		}
	}()
	<-inHandler
	sigterm()
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("prazo vencido não é erro de saída: %v", err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("ficou preso na requisição travada")
	}
	if !log.has("requisições ainda em andamento no fim do prazo") {
		t.Fatalf("o prazo vencido fica no log: %v", log.lines)
	}
}

// O sinal de verdade: SIGTERM chega ao processo e o serve sai limpo.
func TestServeStopsOnSIGTERM(t *testing.T) {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM)
	defer stop()
	log := &logLines{}
	_, done := startServe(t, ctx, http.NotFoundHandler(), noDrain, time.Second, log)
	time.Sleep(20 * time.Millisecond)
	if err := syscall.Kill(os.Getpid(), syscall.SIGTERM); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("SIGTERM é saída limpa: %v", err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("não saiu com o SIGTERM")
	}
	if !log.has("desligado em") {
		t.Fatalf("a saída fica no log: %v", log.lines)
	}
}

// Erro do próprio servidor (escuta fechada) volta como erro, sem esperar sinal.
func TestServeReturnsListenerErrors(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	ln.Close()
	done := make(chan error, 1)
	go func() {
		done <- serve(context.Background(), newHTTPServer("", http.NotFoundHandler()), ln, noDrain, time.Second, (&logLines{}).printf)
	}()
	select {
	case err := <-done:
		if err == nil {
			t.Fatal("escuta fechada precisa virar erro")
		}
	case <-time.After(2 * time.Second):
		t.Fatal("ficou esperando com a escuta fechada")
	}
}
