package api

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"

	"opdeals/internal/orders"
)

// D-COB 3, item 1: o laço SweepCoupons, que devolve ao cliente o cupom de um
// pedido cancelado ou vencido. A rodada (sweepCoupons) já tem teste; aqui o
// teste é só o laço: roda na hora, roda de novo a cada volta e para com o ctx.
// Só dado inventado: cupom "c1" do fakeCoupons, pedido de teste.

// dcobFlakyCoupons falha as primeiras `fails` devoluções e conta as tentativas.
type dcobFlakyCoupons struct {
	*fakeCoupons
	fails int32
	calls atomic.Int32
}

func (c *dcobFlakyCoupons) Release(ctx context.Context, codes []string) error {
	if c.calls.Add(1) <= c.fails {
		return errors.New("api de cupom fora do ar (inventado)")
	}
	return c.fakeCoupons.Release(ctx, codes)
}

func dcobCancelledCouponOrder(t *testing.T, f *checkoutFixture) orders.Order {
	t.Helper()
	o := f.createCouponOrder(t, "c1")
	if _, err := f.s.Checkout.Orders.Update(o.ID, func(cur *orders.Order) { cur.Status = orders.StatusCancelled }); err != nil {
		t.Fatal(err)
	}
	return o
}

func dcobStartSweep(f *checkoutFixture, every time.Duration) (context.CancelFunc, <-chan struct{}) {
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		f.s.SweepCoupons(ctx, every)
	}()
	return cancel, done
}

func dcobWaitReleased(fc *fakeCoupons, within time.Duration) bool {
	deadline := time.Now().Add(within)
	for time.Now().Before(deadline) {
		if len(fc.releasedCodes()) > 0 {
			return true
		}
		time.Sleep(2 * time.Millisecond)
	}
	return len(fc.releasedCodes()) > 0
}

func dcobStopSweep(t *testing.T, cancel context.CancelFunc, done <-chan struct{}) {
	t.Helper()
	cancel()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("SweepCoupons não parou depois que o ctx acabou")
	}
}

func TestDCOBSweepCouponsFirstRoundRunsAtStart(t *testing.T) {
	f, fc := couponServer(t)
	o := dcobCancelledCouponOrder(t, f)
	// A volta é de 1 h: só a rodada inicial cabe nos 2 s do teste.
	cancel, done := dcobStartSweep(f, time.Hour)
	released := dcobWaitReleased(fc, 2*time.Second)
	dcobStopSweep(t, cancel, done)
	if !released {
		t.Fatal("o cupom do pedido cancelado não voltou na rodada inicial")
	}
	got, _ := f.s.Checkout.Orders.Get(o.ID)
	if got.CouponsReleasedAt.IsZero() {
		t.Fatalf("pedido sem a marca de cupom devolvido: %+v", got)
	}
	if codes := fc.releasedCodes(); len(codes) != 1 || codes[0] != "IND-C1" {
		t.Fatalf("devolveu %v, queria só IND-C1", codes)
	}
}

func TestDCOBSweepCouponsTriesAgainOnEachTick(t *testing.T) {
	f, fc := couponServer(t)
	flaky := &dcobFlakyCoupons{fakeCoupons: fc, fails: 2}
	f.s.Checkout.Coupons = flaky
	o := dcobCancelledCouponOrder(t, f)
	cancel, done := dcobStartSweep(f, 5*time.Millisecond)
	released := dcobWaitReleased(fc, 2*time.Second)
	dcobStopSweep(t, cancel, done)
	if !released {
		t.Fatalf("depois de 2 falhas o cupom não voltou: %d tentativas", flaky.calls.Load())
	}
	if n := flaky.calls.Load(); n < 3 {
		t.Fatalf("tentativas = %d, queria pelo menos 3 (inicial + 2 voltas)", n)
	}
	got, _ := f.s.Checkout.Orders.Get(o.ID)
	if got.CouponsReleasedAt.IsZero() {
		t.Fatalf("pedido sem a marca de cupom devolvido: %+v", got)
	}
	if codes := fc.releasedCodes(); len(codes) != 1 {
		t.Fatalf("o cupom voltou %d vezes, queria 1: %v", len(codes), codes)
	}
}

func TestDCOBSweepCouponsStopsWhenContextEnds(t *testing.T) {
	f, fc := couponServer(t)
	cancel, done := dcobStartSweep(f, 5*time.Millisecond)
	time.Sleep(20 * time.Millisecond)
	dcobStopSweep(t, cancel, done)
	// Laço parado: um pedido cancelado depois disso não é mais varrido.
	dcobCancelledCouponOrder(t, f)
	time.Sleep(50 * time.Millisecond)
	if codes := fc.releasedCodes(); len(codes) != 0 {
		t.Fatalf("o laço parado ainda devolveu cupom: %v", codes)
	}
}
