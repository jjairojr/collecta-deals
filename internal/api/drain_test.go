package api

import (
	"context"
	"errors"
	"net/http"
	"os"
	"strings"
	"syscall"
	"testing"
	"time"
)

// drainIn roda o Drain com o prazo dado e devolve o resultado num canal.
func drainIn(s *Server, d time.Duration) <-chan error {
	out := make(chan error, 1)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), d)
		defer cancel()
		out <- s.Drain(ctx)
	}()
	return out
}

func TestDrainWaitsForBackgroundWork(t *testing.T) {
	s := &Server{}
	release := make(chan struct{})
	finished := false
	s.goBackground(func() { <-release; finished = true }, nil)
	done := drainIn(s, 5*time.Second)
	select {
	case err := <-done:
		t.Fatalf("saiu com trabalho em andamento: %v", err)
	case <-time.After(100 * time.Millisecond):
	}
	close(release)
	select {
	case err := <-done:
		if err != nil || !finished {
			t.Fatalf("o trabalho acaba antes da saída: err=%v acabou=%v", err, finished)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("não saiu depois que o trabalho acabou")
	}
}

// Trabalho travado (por exemplo o Mercado Pago sem responder): o Drain desiste no prazo
// em vez de segurar o deploy até o SIGKILL.
func TestDrainGivesUpAtTheDeadline(t *testing.T) {
	s := &Server{}
	stuck := make(chan struct{})
	t.Cleanup(func() { close(stuck) })
	s.goBackground(func() { <-stuck }, nil)
	start := time.Now()
	select {
	case err := <-drainIn(s, 100*time.Millisecond):
		if !errors.Is(err, context.DeadlineExceeded) {
			t.Fatalf("prazo vencido vira erro do prazo: %v", err)
		}
		if took := time.Since(start); took > time.Second {
			t.Fatalf("passou do prazo: %v", took)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("ficou preso no trabalho travado")
	}
}

func TestDrainWithNothingRunningIsImmediate(t *testing.T) {
	s := &Server{}
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	if err := s.Drain(ctx); err != nil {
		t.Fatalf("sem trabalho, sai na hora: %v", err)
	}
}

// Trabalho que começa com o Drain já esperando (uma requisição presa que acaba tarde)
// ainda roda, mas não entra na conta: somar ao WaitGroup durante o Wait é proibido.
func TestWorkStartedDuringDrainRunsUncounted(t *testing.T) {
	s := &Server{}
	stuck := make(chan struct{})
	s.goBackground(func() { <-stuck }, nil)
	done := drainIn(s, 5*time.Second)
	for {
		s.drainMu.Lock()
		on := s.draining
		s.drainMu.Unlock()
		if on {
			break
		}
		time.Sleep(time.Millisecond)
	}
	ran := make(chan struct{})
	late := make(chan struct{})
	t.Cleanup(func() { close(late) })
	s.goBackground(func() { close(ran); <-late }, nil)
	select {
	case <-ran:
	case <-time.After(2 * time.Second):
		t.Fatal("o trabalho tardio também roda")
	}
	close(stuck)
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("o Drain não espera o trabalho tardio: %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("o trabalho tardio entrou na conta do Drain")
	}
}

func TestBackgroundPanicIsCaughtAndCounted(t *testing.T) {
	s := &Server{}
	caught := make(chan any, 1)
	s.goBackground(func() { panic("boom") }, func(r any) { caught <- r })
	if err := <-drainIn(s, 2*time.Second); err != nil {
		t.Fatalf("o panic também libera o Drain: %v", err)
	}
	if r := <-caught; r != "boom" {
		t.Fatalf("panic chega ao log: %v", r)
	}
}

// Pedido trocado com o Mercado Pago travado: num deploy, o servidor espera o
// cancelamento do Pix; com o MP parado, desiste no prazo; quando o MP volta, o Pix é
// cancelado antes de o Drain sair.
func TestDrainWaitsForThePixCancel(t *testing.T) {
	f, gw := cancelServer(t)
	gw.hold = make(chan struct{})
	a := mustCreate(t, f, pixLines(2))
	mustCreate(t, f, pixLines(1)) // o mesmo comprador troca o carrinho: o Pix de a é cancelado por fora
	if err := <-drainIn(f.s, 100*time.Millisecond); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("com o Mercado Pago travado, o Drain espera e desiste no prazo: %v", err)
	}
	done := drainIn(f.s, 5*time.Second)
	close(gw.hold) // o Mercado Pago volta
	if err := <-done; err != nil {
		t.Fatalf("o Drain sai depois do cancelamento: %v", err)
	}
	if gw.status(a.MP.Pix.PaymentID) != "cancelled" {
		t.Fatalf("o Pix já está cancelado quando o Drain sai: %s", gw.status(a.MP.Pix.PaymentID))
	}
}

// O aceite de novidades grava por fora da compra. Num deploy, o servidor espera essa
// gravação; com o disco parado, desiste no prazo; quando o disco volta, o aceite entra.
func TestDrainWaitsForTheOptInWrite(t *testing.T) {
	f, path := consentServer(t)
	if err := syscall.Mkfifo(path, 0o600); err != nil {
		t.Skip(err)
	}
	f.optInLog()
	body := validOrderBody(1, 25000)
	body["marketingOptIn"], body["marketingText"] = true, "checkout-2"
	if rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders()); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "https://mp.test/") {
		t.Fatalf("a compra segue: %d %s", rec.Code, rec.Body)
	}
	if err := <-drainIn(f.s, 100*time.Millisecond); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("com o disco parado, o Drain espera e desiste no prazo: %v", err)
	}
	done := drainIn(f.s, 5*time.Second)
	if err := os.WriteFile(path, []byte("[]"), 0o600); err != nil { // o disco volta
		t.Fatal(err)
	}
	if err := <-done; err != nil {
		t.Fatalf("o Drain sai depois de gravar: %v", err)
	}
	if sum := f.consentSummary(t); sum.Active != 1 {
		t.Fatalf("o aceite já está gravado quando o Drain sai: %+v", sum)
	}
}
