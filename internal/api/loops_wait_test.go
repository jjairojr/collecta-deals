package api

import (
	"context"
	"errors"
	"slices"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"opdeals/internal/collecta"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// G1017: a espera das duas rodadas de fundo, com o relógio falso do synctest.
// Só teste: nenhuma regra de pagamento ou de cupom muda. Mercado Pago e Collecta
// são falsos; nenhum pedido de verdade.

// calls guarda quando cada chamada aconteceu, contado do início da rodada.
type calls struct {
	mu    sync.Mutex
	start time.Time
	at    []time.Duration
}

func (c *calls) mark() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.at = append(c.at, time.Since(c.start))
}

func (c *calls) got() []time.Duration {
	c.mu.Lock()
	defer c.mu.Unlock()
	return slices.Clone(c.at)
}

func minutes(ms ...int) []time.Duration {
	out := make([]time.Duration, 0, len(ms))
	for _, m := range ms {
		out = append(out, time.Duration(m)*time.Minute)
	}
	return out
}

// runFor roda loop por d de relógio falso, para e confere que parou na hora.
func runFor(t *testing.T, d time.Duration, loop func(ctx context.Context)) {
	t.Helper()
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() {
		loop(ctx)
		close(done)
	}()
	time.Sleep(d)
	stopAt := time.Now()
	cancel()
	<-done
	if waited := time.Since(stopAt); waited != 0 {
		t.Fatalf("a rodada demorou %v para parar depois do ctx", waited)
	}
}

// Com o Mercado Pago falhando, a consulta de vencidos espera o dobro a cada vez,
// até 30 minutos, e não passa disso.
func TestRunPaymentCheckBacksOffUpTo30Minutes(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := checkoutServer(t)
		f.expiredOrder(t, 5*time.Minute)
		c := &calls{start: time.Now()}
		f.gw.mu.Lock()
		f.gw.search = func(context.Context, string) ([]mercadopago.PaymentResult, error) {
			c.mark()
			return nil, errors.New("mercado pago fora")
		}
		f.gw.mu.Unlock()

		runFor(t, 2*time.Hour+time.Second, func(ctx context.Context) { f.s.RunPaymentCheck(ctx, time.Minute) })

		// Esperas: 2, 4, 8, 16, depois 30, 30, 30.
		if want := minutes(0, 2, 6, 14, 30, 60, 90, 120); !slices.Equal(c.got(), want) {
			t.Fatalf("consultas em %v, quero %v", c.got(), want)
		}
	})
}

// Quando o Mercado Pago volta, a espera volta a ser a de sempre (every): a
// consulta seguinte do pedido sai no minuto em que ela vence.
func TestRunPaymentCheckResetsWaitAfterSuccess(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := checkoutServer(t)
		o := f.expiredOrder(t, 5*time.Minute)
		c := &calls{start: time.Now()}
		f.gw.mu.Lock()
		f.gw.search = func(context.Context, string) ([]mercadopago.PaymentResult, error) {
			c.mark()
			if len(c.got()) <= 2 {
				return nil, errors.New("mercado pago fora")
			}
			return nil, nil
		}
		f.gw.mu.Unlock()

		runFor(t, 40*time.Minute, func(ctx context.Context) { f.s.RunPaymentCheck(ctx, time.Minute) })

		// Falha em 0 e 2, responde em 6. A próxima consulta do pedido vence 30 min
		// depois do vencimento (25 min daqui): com a espera de volta a 1 min, sai
		// em 25, não em 30 nem depois.
		if want := minutes(0, 2, 6, 25); !slices.Equal(c.got(), want) {
			t.Fatalf("consultas em %v, quero %v", c.got(), want)
		}
		if got := f.order(t, o.ID); got.MP.CheckedAt.IsZero() {
			t.Fatalf("a consulta que respondeu não ficou registrada: %+v", got.MP)
		}
	})
}

// releaseCoupons devolve os cupons com release no lugar do Collecta.
type releaseCoupons struct {
	*fakeCoupons
	calls   *calls
	release func(codes []string) error
}

func (r *releaseCoupons) Release(_ context.Context, codes []string) error {
	r.calls.mark()
	return r.release(codes)
}

func cancelledCouponOrder(t *testing.T, f *checkoutFixture, id string) orders.Order {
	t.Helper()
	o := f.createCouponOrder(t, id)
	o, err := f.s.Checkout.Orders.Update(o.ID, func(cur *orders.Order) { cur.Status = orders.StatusCancelled })
	if err != nil {
		t.Fatal(err)
	}
	return o
}

// A rodada de cupons não aumenta a espera: roda ao começar e depois a cada
// every, também com o Collecta falhando.
func TestSweepCouponsKeepsTheSameWait(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f, fc := couponServer(t)
		cancelledCouponOrder(t, f, "c1")
		c := &calls{start: time.Now()}
		f.s.Checkout.Coupons = &releaseCoupons{fakeCoupons: fc, calls: c, release: func([]string) error { return errors.New("collecta fora") }}

		runFor(t, 5*time.Minute+time.Second, func(ctx context.Context) { f.s.SweepCoupons(ctx, time.Minute) })

		if want := minutes(0, 1, 2, 3, 4, 5); !slices.Equal(c.got(), want) {
			t.Fatalf("liberações em %v, quero %v", c.got(), want)
		}
	})
}

// Liberado uma vez, o pedido sai da rodada.
func TestSweepCouponsStopsAfterRelease(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f, fc := couponServer(t)
		o := cancelledCouponOrder(t, f, "c1")
		c := &calls{start: time.Now()}
		f.s.Checkout.Coupons = &releaseCoupons{fakeCoupons: fc, calls: c, release: func([]string) error {
			if len(c.got()) == 1 {
				return errors.New("collecta fora")
			}
			return nil
		}}

		runFor(t, 5*time.Minute, func(ctx context.Context) { f.s.SweepCoupons(ctx, time.Minute) })

		if want := minutes(0, 1); !slices.Equal(c.got(), want) {
			t.Fatalf("liberações em %v, quero %v", c.got(), want)
		}
		if got := f.order(t, o.ID); got.CouponsReleasedAt.IsZero() {
			t.Fatalf("pedido sem a hora da liberação: %+v", got)
		}
	})
}

// Erro de rede num pedido pula para o seguinte, como a resposta de erro do
// Collecta. Só couponSweepMaxFailures erros de rede seguidos param a rodada.
func TestSweepCouponsRoundOnFailureToday(t *testing.T) {
	cases := []struct {
		name  string
		err   error
		tries int
	}{
		{"erro de rede pula para o próximo", errors.New("collecta fora"), 2},
		{"erro do Collecta segue para o próximo", &collecta.APIError{Status: 409}, 2},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f, fc := couponServer(t)
			cancelledCouponOrder(t, f, "c1")
			cancelledCouponOrder(t, f, "c2")
			var mu sync.Mutex
			var tried []string
			f.s.Checkout.Coupons = &releaseCoupons{fakeCoupons: fc, calls: &calls{start: time.Now()}, release: func(codes []string) error {
				mu.Lock()
				defer mu.Unlock()
				tried = append(tried, codes...)
				// O primeiro pedido da lista falha; o outro daria certo.
				if len(tried) == 1 {
					return tc.err
				}
				return nil
			}}

			f.s.sweepCoupons(t.Context())

			if len(tried) != tc.tries || len(tried) == 2 && tried[0] == tried[1] {
				t.Fatalf("tentou %v, quero %d pedidos diferentes", tried, tc.tries)
			}
		})
	}
}

// Com o Collecta fora, a rodada para no terceiro erro de rede seguido e não
// espera o tempo de cada pedido; um acerto no meio zera a conta.
func TestSweepCouponsStopsAfterFailuresInARow(t *testing.T) {
	cases := []struct {
		name  string
		fail  func(n int) bool
		tries int
	}{
		{"todos falham: para no terceiro", func(int) bool { return true }, couponSweepMaxFailures},
		{"um acerto no meio zera a conta", func(n int) bool { return n != 2 }, 5},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f, fc := couponServer(t)
			for _, id := range []string{"c1", "c2", "c3", "c4", "c5"} {
				cancelledCouponOrder(t, f, id)
			}
			var mu sync.Mutex
			n := 0
			f.s.Checkout.Coupons = &releaseCoupons{fakeCoupons: fc, calls: &calls{start: time.Now()}, release: func([]string) error {
				mu.Lock()
				defer mu.Unlock()
				n++
				if tc.fail(n) {
					return errors.New("collecta fora")
				}
				return nil
			}}

			f.s.sweepCoupons(t.Context())

			if n != tc.tries {
				t.Fatalf("tentou %d pedidos, quero %d", n, tc.tries)
			}
		})
	}
}

// Os números fixos da regra: 3 erros de rede seguidos param a rodada, e a resposta
// de erro do Collecta nunca conta, nem 5 seguidas, nem antes de erros de rede. Ela
// também não zera a conta: os erros de rede antes e depois dela somam.
func TestSweepCouponsFailureRule(t *testing.T) {
	network := errors.New("collecta fora")
	// 409, como o cliente de verdade: ele só dá APIError para 4xx. Um 500 vem
	// como erro comum e conta como erro de rede.
	api := &collecta.APIError{Status: 409}
	cases := []struct {
		name  string
		errs  []error
		tries int
	}{
		{"5 erros de rede: para no 3º", []error{network, network, network, network, network}, 3},
		{"5 erros do Collecta: tenta os 5", []error{api, api, api, api, api}, 5},
		{"2 do Collecta e 3 de rede: tenta os 5", []error{api, api, network, network, network}, 5},
		{"rede, rede, Collecta, rede, rede: para no 4º", []error{network, network, api, network, network}, 4},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f, fc := couponServer(t)
			for _, id := range []string{"c1", "c2", "c3", "c4", "c5"} {
				cancelledCouponOrder(t, f, id)
			}
			var mu sync.Mutex
			n := 0
			f.s.Checkout.Coupons = &releaseCoupons{fakeCoupons: fc, calls: &calls{start: time.Now()}, release: func([]string) error {
				mu.Lock()
				defer mu.Unlock()
				n++
				return tc.errs[n-1]
			}}

			f.s.sweepCoupons(t.Context())

			if n != tc.tries {
				t.Fatalf("tentou %d pedidos, quero %d", n, tc.tries)
			}
		})
	}
}
