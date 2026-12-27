package api

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// G1048: quando a consulta ao Mercado Pago falha, RunPaymentCheck espera o dobro a
// cada falha, e volta ao passo normal na primeira rodada boa. Gateway falso, pedido
// inventado e passo de 1 ms só no teste: as constantes do servidor (30 min de teto,
// 5 por rodada, 2 min, 30 min e 6 h) ficam como estão.

var errMPDown = errors.New("mercadopago busca: HTTP 503")

// runCheck roda RunPaymentCheck com passo de 1 ms até stop fechar, e garante que ele
// para quando o ctx acaba.
func runCheck(t *testing.T, f *checkoutFixture, stop <-chan struct{}) {
	t.Helper()
	logOf(t, func() {
		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan struct{})
		go func() {
			f.s.RunPaymentCheck(ctx, time.Millisecond)
			close(done)
		}()
		select {
		case <-stop:
		case <-time.After(10 * time.Second):
			t.Error("a consulta parou de perguntar ao Mercado Pago")
		}
		cancel()
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			t.Error("RunPaymentCheck não parou com o ctx cancelado")
		}
	})
}

func TestG1048PaymentCheckDoublesTheWaitOnFailure(t *testing.T) {
	f := checkoutServer(t)
	f.expiredOrder(t, 5*time.Minute)
	const calls = 8
	var mu sync.Mutex
	var at []time.Time
	stop := make(chan struct{})
	f.gw.search = func(context.Context, string) ([]mercadopago.PaymentResult, error) {
		mu.Lock()
		defer mu.Unlock()
		if len(at) < calls {
			at = append(at, time.Now())
			if len(at) == calls {
				close(stop)
			}
		}
		return nil, errMPDown
	}
	runCheck(t, f, stop)
	mu.Lock()
	defer mu.Unlock()
	if len(at) != calls {
		t.Fatalf("consultas = %d, quero %d", len(at), calls)
	}
	// Depois da falha i, a espera é 2^i passos. time.After nunca volta antes, então o
	// piso vale em qualquer máquina.
	for i := 1; i < calls; i++ {
		gap := at[i].Sub(at[i-1])
		if floor := time.Duration(1<<i) * time.Millisecond; gap < floor {
			t.Errorf("espera depois da falha %d = %v, quero pelo menos %v", i, gap, floor)
		}
	}
}

func TestG1048PaymentCheckResetsTheWaitAfterSuccess(t *testing.T) {
	f := checkoutServer(t)
	a := f.expiredOrder(t, 5*time.Minute)
	const failures = 9 // depois delas a espera é 512 passos
	var mu sync.Mutex
	var refs []string
	var okAt, nextAt time.Time
	var bID string
	var createErr error
	stop := make(chan struct{})
	f.gw.search = func(_ context.Context, ref string) ([]mercadopago.PaymentResult, error) {
		mu.Lock()
		defer mu.Unlock()
		refs = append(refs, ref)
		switch n := len(refs); {
		case n <= failures:
			return nil, errMPDown
		case n == failures+1:
			// A rodada boa. Um pedido novo vence agora, para a próxima rodada ter o
			// que perguntar.
			okAt = time.Now()
			b, err := f.s.Checkout.Orders.Create(func(map[string]int, []orders.Order) (orders.Order, error) {
				return orders.Order{Status: orders.StatusPending, MP: orders.MP{PreferenceID: "pref-g1048"}, ExpiresAt: time.Now().Add(-5 * time.Minute)}, nil
			})
			bID, createErr = b.ID, err
			return nil, nil
		case n == failures+2:
			nextAt = time.Now()
			close(stop)
		}
		return nil, nil
	}
	runCheck(t, f, stop)
	mu.Lock()
	defer mu.Unlock()
	if createErr != nil {
		t.Fatal(createErr)
	}
	if len(refs) < failures+2 {
		t.Fatalf("consultas = %d, quero %d", len(refs), failures+2)
	}
	for i := 0; i <= failures; i++ {
		if refs[i] != a.ID {
			t.Fatalf("consulta %d foi do pedido %q, quero o vencido %q", i+1, refs[i], a.ID)
		}
	}
	if refs[failures+1] != bID {
		t.Fatalf("depois da rodada boa a consulta foi do pedido %q, quero o novo %q", refs[failures+1], bID)
	}
	// Sem voltar ao passo normal, a próxima rodada esperaria 512 passos ou mais.
	if gap := nextAt.Sub(okAt); gap >= 250*time.Millisecond {
		t.Fatalf("depois da rodada boa a consulta esperou %v: a espera não voltou ao passo normal", gap)
	}
	if o := f.order(t, a.ID); o.MP.CheckedAt.IsZero() {
		t.Fatal("a rodada boa não marcou o pedido como consultado")
	}
}
