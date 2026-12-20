package api

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// pixReadGateway conta as consultas ao Mercado Pago e simula queda ou demora.
type pixReadGateway struct {
	*pixGatewayFake
	cmu      sync.Mutex
	calls    int
	down     error
	slow     bool
	deadline time.Duration
}

func (g *pixReadGateway) GetPayment(ctx context.Context, id int64) (mercadopago.Payment, error) {
	g.cmu.Lock()
	g.calls++
	down, slow := g.down, g.slow
	if d, ok := ctx.Deadline(); ok {
		g.deadline = time.Until(d)
	}
	g.cmu.Unlock()
	if down != nil {
		return mercadopago.Payment{}, down
	}
	if slow {
		select {
		case <-ctx.Done():
			return mercadopago.Payment{}, ctx.Err()
		case <-time.After(10 * time.Second):
		}
	}
	return g.pixGatewayFake.GetPayment(ctx, id)
}

func (g *pixReadGateway) count() int {
	g.cmu.Lock()
	defer g.cmu.Unlock()
	return g.calls
}

func pixReadServer(t *testing.T) (*checkoutFixture, *pixReadGateway, string) {
	t.Helper()
	f, pix := pixServer(t, true)
	gw := &pixReadGateway{pixGatewayFake: pix}
	f.s.Checkout.Gateway = gw
	id := createCardOrder(t, f, pixOrderBody()).ID
	return f, gw, id
}

func (f *checkoutFixture) sold(t *testing.T) int {
	t.Helper()
	n := 0
	for _, tr := range f.soldTrades(t) {
		n += tr.Qty
	}
	return n
}

// nextTurn faz de conta que a última conferência do pedido foi há mais de 30 s.
func (f *checkoutFixture) nextTurn(id string) {
	f.s.pixReads.mu.Lock()
	defer f.s.pixReads.mu.Unlock()
	f.s.pixReads.last[id] = time.Now().Add(-pixReadEvery - time.Second)
}

func TestPixReadPaysThePendingOrder(t *testing.T) {
	f, gw, id := pixReadServer(t)
	gw.move(testPixID, "approved", "accredited")
	pub, raw := f.public(t, id)
	if pub.Status != orders.StatusPaid || pub.Pix == nil || pub.Pix.Code != "" || strings.Contains(raw, testPixCode) {
		t.Fatalf("leitura depois do Pix pago = %s", raw)
	}
	o := f.order(t, id)
	if o.PaidAt.IsZero() || f.sold(t) != 2 || gw.count() != 1 {
		t.Fatalf("pedido = %s, vendidos = %d, consultas = %d", o.Status, f.sold(t), gw.count())
	}
	f.nextTurn(id)
	f.public(t, id)
	if f.sold(t) != 2 || gw.count() != 1 {
		t.Fatalf("pago foi conferido de novo: vendidos = %d, consultas = %d", f.sold(t), gw.count())
	}
}

func TestPixReadMercadoPagoDownKeepsWaiting(t *testing.T) {
	f, gw, id := pixReadServer(t)
	gw.down = errors.New("mercadopago payment 5001: HTTP 500")
	gw.move(testPixID, "approved", "accredited")
	rec := f.do(t, http.MethodGet, "/api/orders/"+id, nil, storefrontHeaders())
	if rec.Code != http.StatusOK || strings.Contains(rec.Body.String(), "mercadopago") {
		t.Fatalf("queda do Mercado Pago chegou ao cliente: %d %s", rec.Code, rec.Body)
	}
	pub, _ := f.public(t, id)
	if pub.Status != orders.StatusPending || pub.Pix == nil || pub.Pix.Code != testPixCode || f.sold(t) != 0 {
		t.Fatalf("queda mudou o pedido: %s, vendidos = %d", pub.Status, f.sold(t))
	}
	if gw.deadline <= 0 || gw.deadline > pixReadTimeout || pixReadTimeout != 5*time.Second {
		t.Fatalf("limite da consulta = %v (teto %v)", gw.deadline, pixReadTimeout)
	}
}

func TestPixReadMercadoPagoSlowKeepsWaiting(t *testing.T) {
	f, gw, id := pixReadServer(t)
	old := pixReadTimeout
	pixReadTimeout = 50 * time.Millisecond
	t.Cleanup(func() { pixReadTimeout = old })
	gw.slow = true
	gw.move(testPixID, "approved", "accredited")
	start := time.Now()
	pub, _ := f.public(t, id)
	if took := time.Since(start); took > 2*time.Second {
		t.Fatalf("a leitura esperou o Mercado Pago lento: %v", took)
	}
	if pub.Status != orders.StatusPending || f.sold(t) != 0 || gw.count() != 1 {
		t.Fatalf("demora mudou o pedido: %s, vendidos = %d, consultas = %d", pub.Status, f.sold(t), gw.count())
	}
}

func TestPixReadOncePer30Seconds(t *testing.T) {
	f, gw, id := pixReadServer(t)
	f.public(t, id)
	f.public(t, id)
	if gw.count() != 1 {
		t.Fatalf("2 leituras em 30 s = %d consultas", gw.count())
	}
	var wg sync.WaitGroup
	f.nextTurn(id)
	for range 5 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			f.do(t, http.MethodGet, "/api/orders/"+id, nil, storefrontHeaders())
		}()
	}
	wg.Wait()
	if gw.count() != 2 {
		t.Fatalf("5 leituras juntas depois de 30 s = %d consultas no total", gw.count())
	}
	if o := f.order(t, id); len(o.MP.Attempts) != 1 || o.MP.Attempts[0].Status != "pending" {
		t.Fatalf("pendente sem mudança regravou o pedido: %+v", o.MP.Attempts)
	}
}

func TestPixReadButtonCountsAsTheCheck(t *testing.T) {
	f, gw, id := pixReadServer(t)
	f.do(t, http.MethodGet, "/api/orders/"+id+"?payment_id=5001", nil, storefrontHeaders())
	f.public(t, id)
	if gw.count() != 1 {
		t.Fatalf("leitura com payment_id e outra logo depois = %d consultas", gw.count())
	}
}

func TestPixReadPaidAfterTheDeadlineStaysPaid(t *testing.T) {
	f, gw, id := pixReadServer(t)
	gw.move(testPixID, "approved", "accredited")
	f.public(t, id)
	f.expire(t, id)
	gw.move(testPixID, "cancelled", "expired")
	f.nextTurn(id)
	pub, _ := f.public(t, id)
	if pub.Status != orders.StatusPaid || f.sold(t) != 2 || gw.count() != 1 {
		t.Fatalf("pago lido depois das 2 h = %s, vendidos = %d, consultas = %d", pub.Status, f.sold(t), gw.count())
	}
	if o := f.order(t, id); o.Status != orders.StatusPaid {
		t.Fatalf("pedido gravado = %s", o.Status)
	}
}

func TestPixReadNotExpiredOrders(t *testing.T) {
	f, gw, id := pixReadServer(t)
	f.expire(t, id)
	gw.move(testPixID, "approved", "accredited")
	if pub, _ := f.public(t, id); pub.Status != orders.StatusExpired || gw.count() != 0 {
		t.Fatalf("vencido foi conferido na leitura: %s, %d consultas", pub.Status, gw.count())
	}
}

func TestPixReadThenNoticeDeductsOnce(t *testing.T) {
	f, gw, id := pixReadServer(t)
	gw.move(testPixID, "approved", "accredited")
	f.public(t, id)
	f.notify(t, testPixID)
	f.notify(t, testPixID)
	o := f.order(t, id)
	if o.Status != orders.StatusPaid || f.sold(t) != 2 || strings.Contains(o.Notes, "duplicado") {
		t.Fatalf("aviso depois da conferência: %s, vendidos = %d, notas = %q", o.Status, f.sold(t), o.Notes)
	}
}

func TestPixReadCardOrderNotChecked(t *testing.T) {
	f, pix := pixServer(t, true)
	gw := &pixReadGateway{pixGatewayFake: pix}
	f.s.Checkout.Gateway = gw
	card := createCardOrder(t, f, cardOrderBody()).ID
	f.public(t, card)
	if gw.count() != 0 {
		t.Fatal("pedido sem Pix do site foi conferido na leitura")
	}
}

func TestPixReadLogsNothingPrivate(t *testing.T) {
	f, gw, id := pixReadServer(t)
	log := captureStdout(t, func() {
		gw.move(testPixID, "approved", "accredited")
		f.public(t, id)
		gw.down = errors.New("mercadopago payment 5001: HTTP 404")
		if rec := f.webhook(t, "5001", testWebhookSecret); rec.Code != http.StatusInternalServerError {
			t.Errorf("aviso com leitura falha = %d", rec.Code)
		}
	})
	if !strings.Contains(log, "[CHECKOUT] aviso do pagamento: leitura no Mercado Pago falhou, mercadopago payment 5001: HTTP 404") {
		t.Fatalf("falta a linha do aviso:\n%s", log)
	}
	for _, private := range []string{testPixCode, testPixQR, "52998224725", "ana@example.com", "99999", "Souza"} {
		if strings.Contains(log, private) {
			t.Fatalf("o log mostra %q:\n%s", private, log)
		}
	}
}
