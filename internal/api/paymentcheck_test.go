package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"opdeals/internal/logx"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// logOf devolve o que fn escreveu no log do checkout (que vai para a saída padrão).
func logOf(t *testing.T, fn func()) string {
	t.Helper()
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	old := os.Stdout
	os.Stdout = w
	defer func() { os.Stdout = old }()
	fn()
	os.Stdout = old
	w.Close()
	out, _ := io.ReadAll(r)
	return string(out)
}

// expiredOrder é um pedido vencido há ago.
func (f *checkoutFixture) expiredOrder(t *testing.T, ago time.Duration) orders.Order {
	t.Helper()
	o := f.createOrder(t)
	got, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) { x.ExpiresAt = time.Now().Add(-ago) })
	if err != nil {
		t.Fatal(err)
	}
	return got
}

func (f *checkoutFixture) answer(list ...mercadopago.PaymentResult) *int {
	calls := 0
	f.gw.search = func(context.Context, string) ([]mercadopago.PaymentResult, error) {
		calls++
		return list, nil
	}
	return &calls
}

func (f *checkoutFixture) order(t *testing.T, id string) orders.Order {
	t.Helper()
	o, err := f.s.Checkout.Orders.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	return o
}

var mpTime = time.Date(2026, 11, 29, 18, 25, 0, 0, time.UTC)

func TestCheckWithoutPayment(t *testing.T) {
	f := checkoutServer(t)
	o := f.expiredOrder(t, 5*time.Minute)
	calls := f.answer()
	if err := f.s.paymentCheckTick(t.Context()); err != nil {
		t.Fatal(err)
	}
	got := f.order(t, o.ID)
	if *calls != 1 || len(got.MP.Attempts) != 0 || got.MP.CheckedAt.IsZero() || got.Status != orders.StatusPending {
		t.Fatalf("chamadas %d, pedido %s, mp %+v", *calls, got.Status, got.MP)
	}
	// Já respondeu: só volta a perguntar no próximo momento (30 min).
	if err := f.s.paymentCheckTick(t.Context()); err != nil || *calls != 1 {
		t.Fatalf("perguntou de novo: %d, %v", *calls, err)
	}
}

func TestCheckRecordsRefusalAndChangesNothingElse(t *testing.T) {
	f := checkoutServer(t)
	o := f.expiredOrder(t, 5*time.Minute)
	f.answer(mercadopago.PaymentResult{ID: 7, Status: "rejected", StatusDetail: "cc_rejected_high_risk", CreatedAt: mpTime})
	log := logOf(t, func() {
		if err := f.s.paymentCheckTick(t.Context()); err != nil {
			t.Error(err)
		}
	})
	got := f.order(t, o.ID)
	if len(got.MP.Attempts) != 1 {
		t.Fatalf("tentativas = %+v", got.MP.Attempts)
	}
	a := got.MP.Attempts[0]
	if a.PaymentID != 7 || a.Status != "rejected" || a.StatusDetail != "cc_rejected_high_risk" || !a.CreatedAt.Equal(mpTime) || a.OrderStatus != orders.StatusExpired {
		t.Fatalf("tentativa = %+v", a)
	}
	// Situação, motivo e hora; o resto do objeto são o número e os carimbos.
	body, _ := json.Marshal(a)
	var fields map[string]any
	_ = json.Unmarshal(body, &fields)
	allowed := map[string]bool{"paymentID": true, "status": true, "statusDetail": true, "orderStatus": true, "createdAt": true, "firstSeenAt": true, "lastSeenAt": true}
	for k := range fields {
		if !allowed[k] {
			t.Errorf("gravou %s", k)
		}
	}
	// Fora as tentativas e os carimbos, o pedido é o mesmo.
	want, _ := json.Marshal(o)
	got.MP.Attempts, got.MP.CheckedAt, got.UpdatedAt = o.MP.Attempts, o.MP.CheckedAt, o.UpdatedAt
	if have, _ := json.Marshal(got); string(have) != string(want) {
		t.Fatalf("o pedido mudou:\n%s\n%s", have, want)
	}
	for _, secret := range []string{o.Buyer.Name, o.Buyer.Email, o.Buyer.Phone, o.Buyer.CPF} {
		if secret != "" && strings.Contains(log, secret) {
			t.Errorf("dado do comprador no log: %s", log)
		}
	}
	if page := f.do(t, http.MethodGet, "/api/orders/"+o.ID, nil, nil).Body.String(); strings.Contains(page, "attempts") || strings.Contains(page, "checkedAt") || strings.Contains(page, "cc_rejected") {
		t.Errorf("vazou para a página do pedido: %s", page)
	}
}

// approvedFound faz a busca achar o pagamento id aprovado e a leitura devolver pay.
func (f *checkoutFixture) approvedFound(id int64, pay mercadopago.Payment) *int {
	f.gw.mu.Lock()
	f.gw.payments[id] = pay
	f.gw.mu.Unlock()
	return f.answer(mercadopago.PaymentResult{ID: id, Status: "approved", StatusDetail: "accredited", CreatedAt: mpTime})
}

// G908: aprovado achado na consulta do vencido é gravado como o aviso grava.
func TestCheckSettlesApprovedPayment(t *testing.T) {
	f := checkoutServer(t)
	o := f.expiredOrder(t, 5*time.Minute)
	f.approvedFound(8, cardPayment(8, o.ID, "approved", "accredited", 3))
	log := logOf(t, func() {
		if err := f.s.paymentCheckTick(t.Context()); err != nil {
			t.Error(err)
		}
	})
	got := f.order(t, o.ID)
	if got.Status != orders.StatusPaid || got.PaidAt.IsZero() || got.MP.PaymentID != 8 || got.MP.Status != "approved" || got.MP.CheckedAt.IsZero() {
		t.Fatalf("pedido = %s %+v", got.Status, got.MP)
	}
	if n := soldUnits(f.soldTrades(t)); n != 2 {
		t.Fatalf("baixou %d unidades", n)
	}
	// A tentativa é a da leitura (com as parcelas), uma só.
	if len(got.MP.Attempts) != 1 || got.MP.Attempts[0].Installments != 3 {
		t.Fatalf("tentativas = %+v", got.MP.Attempts)
	}
	if !strings.Contains(log, "pagamento 8 aprovado, gravado pela consulta: pedido paid") || strings.Contains(log, "conferir no Mercado Pago") {
		t.Fatalf("log = %s", log)
	}
	for _, secret := range []string{o.ID, o.Buyer.Name, o.Buyer.Email, o.Buyer.CPF} {
		if secret != "" && strings.Contains(log, secret) {
			t.Errorf("log com %q: %s", secret, log)
		}
	}
}

// Só approved na leitura e com a referência deste pedido. O valor igual não basta.
func TestCheckSettlesOnlyApprovedOfThisOrder(t *testing.T) {
	cases := []struct {
		name string
		pay  func(o orders.Order) mercadopago.Payment
	}{
		{"de outro pedido, mesmo valor", func(o orders.Order) mercadopago.Payment {
			return cardPayment(8, "outro-pedido", "approved", "accredited", 1)
		}},
		{"sem referência", func(o orders.Order) mercadopago.Payment {
			return cardPayment(8, "", "approved", "accredited", 1)
		}},
		{"em análise na leitura", func(o orders.Order) mercadopago.Payment {
			return cardPayment(8, o.ID, "in_process", "pending_review_manual", 1)
		}},
		{"estornado na leitura", func(o orders.Order) mercadopago.Payment {
			return cardPayment(8, o.ID, "refunded", "refunded", 1)
		}},
		{"leitura devolve outro número", func(o orders.Order) mercadopago.Payment {
			return cardPayment(9, o.ID, "approved", "accredited", 1)
		}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f := checkoutServer(t)
			o := f.expiredOrder(t, 5*time.Minute)
			f.approvedFound(8, c.pay(o))
			log := logOf(t, func() { _ = f.s.paymentCheckTick(t.Context()) })
			got := f.order(t, o.ID)
			if got.Status != orders.StatusPending || !got.PaidAt.IsZero() || got.MP.PaymentID != 0 || len(f.soldTrades(t)) != 0 {
				t.Fatalf("pagou: %s %+v", got.Status, got.MP)
			}
			if !strings.Contains(log, "APROVADO e o pedido segue expired, conferir no Mercado Pago") {
				t.Fatalf("log = %s", log)
			}
		})
	}
	// Busca diz em análise e a leitura diz aprovado: fica para o aviso, como hoje.
	f := checkoutServer(t)
	o := f.expiredOrder(t, 5*time.Minute)
	f.gw.payments[8] = cardPayment(8, o.ID, "approved", "accredited", 1)
	f.answer(mercadopago.PaymentResult{ID: 8, Status: "in_process", CreatedAt: mpTime})
	_ = logOf(t, func() { _ = f.s.paymentCheckTick(t.Context()) })
	if got := f.order(t, o.ID); got.Status != orders.StatusPending || got.MP.PaymentID != 0 {
		t.Fatalf("pagou pelo em análise: %s", got.Status)
	}
}

// Idempotente: a consulta 2 vezes e o aviso atrasado depois gravam pago 1 vez e
// baixam o estoque 1 vez.
func TestCheckSettleIsIdempotent(t *testing.T) {
	f := checkoutServer(t)
	o := f.expiredOrder(t, 5*time.Minute)
	f.approvedFound(8, cardPayment(8, o.ID, "approved", "accredited", 3))
	_ = logOf(t, func() { _ = f.s.paymentCheckTick(t.Context()) })
	first := f.order(t, o.ID)
	sold := f.soldTrades(t)
	if first.Status != orders.StatusPaid || soldUnits(sold) != 2 {
		t.Fatalf("primeira: %s, %d unidades", first.Status, soldUnits(sold))
	}
	_ = logOf(t, func() {
		// A rodada não pega o pago de novo; a consulta chamada direto (rodada que leu
		// a lista antes do pago) e o aviso atrasado também não mudam nada.
		if err := f.s.paymentCheckTick(t.Context()); err != nil {
			t.Error(err)
		}
		if err := f.s.checkExpiredOrder(t.Context(), o); err != nil {
			t.Error(err)
		}
		if rec := f.webhook(t, "8", testWebhookSecret); rec.Code != http.StatusOK {
			t.Errorf("aviso: %d", rec.Code)
		}
	})
	got := f.order(t, o.ID)
	if got.Status != orders.StatusPaid || !got.PaidAt.Equal(first.PaidAt) || got.Notes != first.Notes || len(got.MP.Attempts) != 1 {
		t.Fatalf("mudou: %s %q %+v", got.Status, got.Notes, got.MP.Attempts)
	}
	if again := f.soldTrades(t); len(again) != len(sold) || soldUnits(again) != 2 {
		t.Fatalf("baixou de novo: %d unidades", soldUnits(again))
	}

	// Ao mesmo tempo: duas consultas e o aviso juntos.
	g := checkoutServer(t)
	p := g.expiredOrder(t, 5*time.Minute)
	g.gw.payments[8] = cardPayment(8, p.ID, "approved", "accredited", 3)
	// Busca sem contador: as duas consultas chamam ao mesmo tempo.
	g.gw.search = func(context.Context, string) ([]mercadopago.PaymentResult, error) {
		return []mercadopago.PaymentResult{{ID: 8, Status: "approved", CreatedAt: mpTime}}, nil
	}
	_ = logOf(t, func() {
		var wg sync.WaitGroup
		for range 2 {
			wg.Go(func() { _ = g.s.checkExpiredOrder(t.Context(), p) })
		}
		wg.Go(func() { g.webhook(t, "8", testWebhookSecret) })
		wg.Wait()
	})
	if got := g.order(t, p.ID); got.Status != orders.StatusPaid || len(got.MP.Attempts) != 1 || strings.Contains(got.Notes, "duplicado") || soldUnits(g.soldTrades(t)) != 2 {
		t.Fatalf("juntos: %s %q, %d unidades", got.Status, got.Notes, soldUnits(g.soldTrades(t)))
	}
}

// Vencido e sem estoque: o mesmo resultado do aviso (oversold, as notas e o alerta
// "Sem estoque" do painel, que sai da situação), mais a linha no log.
func TestCheckOversoldMatchesNotice(t *testing.T) {
	run := func(byCheck bool) (orders.Order, string) {
		f := checkoutServer(t)
		late := f.expiredOrder(t, 5*time.Minute)
		mustCreate(t, f, otherBuyer(validOrderBody(2, 25000)))
		f.approvedFound(700, cardPayment(700, late.ID, "approved", "accredited", 1))
		log := logOf(t, func() {
			if byCheck {
				_ = f.s.paymentCheckTick(t.Context())
			} else {
				f.webhook(t, "700", testWebhookSecret)
			}
		})
		if n := soldUnits(f.soldTrades(t)); n != 0 {
			t.Fatalf("vendeu %d unidades do outro comprador", n)
		}
		return f.order(t, late.ID), log
	}
	byCheck, log := run(true)
	byNotice, _ := run(false)
	if byCheck.Status != orders.StatusOversold || byCheck.MP.PaymentID != 700 ||
		!strings.Contains(byCheck.Notes, "pagamento 700 aprovado com o pedido já vencido") || !strings.Contains(byCheck.Notes, takenNote) {
		t.Fatalf("consulta: %s %q", byCheck.Status, byCheck.Notes)
	}
	if byNotice.Status != byCheck.Status || byNotice.Notes != byCheck.Notes || byNotice.MP.PaymentID != byCheck.MP.PaymentID {
		t.Fatalf("diferente do aviso:\n%s %q\n%s %q", byCheck.Status, byCheck.Notes, byNotice.Status, byNotice.Notes)
	}
	if !strings.Contains(log, "pedido oversold, pago sem estoque") {
		t.Fatalf("log = %s", log)
	}
}

// O caso da G899: pago na página do Mercado Pago com o arquivo de pedidos sem gravar.
// A consulta não marca nada; com o disco de volta, a rodada seguinte grava o pago.
func TestCheckSettlesAfterDiskComesBack(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root grava em pasta sem permissão")
	}
	f := checkoutServer(t)
	odir := t.TempDir()
	f.s.Checkout.Orders = orders.NewStore(filepath.Join(odir, "orders.json"), logx.New(io.Discard))
	o := f.expiredOrder(t, 5*time.Minute)
	f.approvedFound(8, cardPayment(8, o.ID, "approved", "accredited", 1))
	if err := os.Chmod(odir, 0o555); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chmod(odir, 0o755) })
	var err error
	_ = logOf(t, func() { err = f.s.paymentCheckTick(t.Context()) })
	cur := f.order(t, o.ID)
	if chmod := os.Chmod(odir, 0o755); chmod != nil {
		t.Fatal(chmod)
	}
	if err == nil || cur.Status != orders.StatusPending || !cur.MP.CheckedAt.IsZero() {
		t.Fatalf("disco fora: erro %v, pedido %s %+v", err, cur.Status, cur.MP)
	}
	// A venda que o estoque já gravou na tentativa é adotada, não vendida de novo
	// (igual ao aviso repetido, lote 129).
	_ = logOf(t, func() { err = f.s.paymentCheckTick(t.Context()) })
	got := f.order(t, o.ID)
	if err != nil || got.Status != orders.StatusPaid || soldUnits(f.soldTrades(t)) != 2 || strings.Contains(got.Notes, "sem estoque") {
		t.Fatalf("disco de volta: erro %v, pedido %s %q, %d unidades", err, got.Status, got.Notes, soldUnits(f.soldTrades(t)))
	}
}

// Leitura do pagamento falha: nada gravado e sem marcar a consulta; a próxima rodada
// tenta de novo e grava.
func TestCheckReadFailureIsRetried(t *testing.T) {
	f := checkoutServer(t)
	o := f.expiredOrder(t, 5*time.Minute)
	f.answer(mercadopago.PaymentResult{ID: 8, Status: "approved", CreatedAt: mpTime})
	_ = logOf(t, func() {
		if f.s.paymentCheckTick(t.Context()) == nil {
			t.Error("a falha não voltou")
		}
	})
	if got := f.order(t, o.ID); got.Status != orders.StatusPending || !got.MP.CheckedAt.IsZero() || len(got.MP.Attempts) != 0 {
		t.Fatalf("depois da falha: %s %+v", got.Status, got.MP)
	}
	f.gw.payments[8] = cardPayment(8, o.ID, "approved", "accredited", 1)
	_ = logOf(t, func() { _ = f.s.paymentCheckTick(t.Context()) })
	if got := f.order(t, o.ID); got.Status != orders.StatusPaid {
		t.Fatalf("não gravou na segunda: %s", got.Status)
	}
}

// O que o sistema já faz hoje, e segue fazendo: aviso assinado de aprovado que
// chega depois do vencimento paga o pedido, também depois da consulta.
func TestSignedApprovalAfterExpiryStillPays(t *testing.T) {
	f := checkoutServer(t)
	o := f.expiredOrder(t, 5*time.Minute)
	f.answer(mercadopago.PaymentResult{ID: 9, Status: "approved", StatusDetail: "accredited", CreatedAt: mpTime})
	_ = logOf(t, func() { _ = f.s.paymentCheckTick(t.Context()) })
	f.gw.payments[9] = cardPayment(9, o.ID, "approved", "accredited", 3)
	_ = logOf(t, func() { f.webhook(t, "9", testWebhookSecret) })
	got := f.order(t, o.ID)
	if got.Status != orders.StatusPaid || got.MP.PaymentID != 9 || len(got.MP.Attempts) != 1 || got.MP.Attempts[0].Installments != 3 {
		t.Fatalf("pedido = %s %+v", got.Status, got.MP)
	}
}

// Mercado Pago parado: a consulta tem prazo, e enquanto ela espera o pedido já
// está vencido, o checkout cria outro e a página responde.
func TestCheckTimeoutDoesNotBlockTheShop(t *testing.T) {
	f := checkoutServer(t)
	o := f.expiredOrder(t, 5*time.Minute)
	started := make(chan time.Duration, 1)
	f.gw.search = func(ctx context.Context, _ string) ([]mercadopago.PaymentResult, error) {
		left := time.Duration(0)
		if d, ok := ctx.Deadline(); ok {
			left = time.Until(d)
		}
		started <- left
		<-ctx.Done()
		return nil, ctx.Err()
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- f.s.paymentCheckTick(ctx) }()
	if left := <-started; left <= 0 || left > paymentCheckTimeout {
		t.Fatalf("consulta sem prazo: %s", left)
	}
	shop := make(chan struct{})
	go func() {
		defer close(shop)
		for _, rec := range []int{
			f.do(t, http.MethodPost, "/api/orders", validOrderBody(2, 25000), storefrontHeaders()).Code,
			f.do(t, http.MethodGet, "/api/orders/"+o.ID, nil, nil).Code,
			f.do(t, http.MethodGet, "/api/storefront", nil, nil).Code,
		} {
			if rec != http.StatusOK {
				t.Errorf("a loja respondeu %d durante a consulta", rec)
			}
		}
	}()
	select {
	case <-shop:
	case <-time.After(3 * time.Second):
		t.Fatal("a consulta travou a loja")
	}
	if got := f.order(t, o.ID); orders.EffectiveStatus(got, time.Now()) != orders.StatusExpired {
		t.Fatalf("o vencimento esperou a consulta: %s", got.Status)
	}
	cancel()
	if err := <-done; err == nil {
		t.Fatal("a falha não voltou")
	}
	if got := f.order(t, o.ID); !got.MP.CheckedAt.IsZero() || len(got.MP.Attempts) != 0 {
		t.Fatalf("falha marcada como resposta: %+v", got.MP)
	}
}

func TestCheckFailureIsRetriedAndDoesNotStarveOthers(t *testing.T) {
	f := checkoutServer(t)
	a := f.expiredOrder(t, 5*time.Minute)
	// O mais novo vem antes na lista, e é o que falha.
	b, err := f.s.Checkout.Orders.Create(func(map[string]int, []orders.Order) (orders.Order, error) {
		return orders.Order{MP: orders.MP{PreferenceID: "p"}, ExpiresAt: time.Now().Add(-5 * time.Minute)}, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	f.gw.search = func(_ context.Context, ref string) ([]mercadopago.PaymentResult, error) {
		if ref == b.ID {
			return nil, errors.New("mercadopago busca: HTTP 500")
		}
		return nil, nil
	}
	_ = logOf(t, func() {
		if f.s.paymentCheckTick(t.Context()) == nil {
			t.Error("a falha não voltou")
		}
	})
	if f.order(t, a.ID).MP.CheckedAt.IsZero() || !f.order(t, b.ID).MP.CheckedAt.IsZero() {
		t.Fatal("um pedido com falha segurou o outro, ou foi marcado como respondido")
	}
	calls := f.answer()
	_ = f.s.paymentCheckTick(t.Context())
	if *calls != 1 || f.order(t, b.ID).MP.CheckedAt.IsZero() {
		t.Fatalf("não tentou de novo: %d", *calls)
	}
}

func TestCheckPanicDoesNotKillTheServer(t *testing.T) {
	f := checkoutServer(t)
	f.expiredOrder(t, 5*time.Minute)
	f.gw.search = func(context.Context, string) ([]mercadopago.PaymentResult, error) { panic("boom") }
	_ = logOf(t, func() {
		if f.s.paymentCheckTick(t.Context()) == nil {
			t.Error("panic sem erro")
		}
	})
}

// Resposta repetida: uma tentativa só, e sem nova linha no log.
func TestCheckRepeatedAnswer(t *testing.T) {
	f := checkoutServer(t)
	o := f.expiredOrder(t, 5*time.Minute)
	p := mercadopago.PaymentResult{ID: 7, Status: "rejected", StatusDetail: "cc_rejected_high_risk", CreatedAt: mpTime}
	f.answer(p, p)
	_ = logOf(t, func() { _ = f.s.paymentCheckTick(t.Context()) })
	first := f.order(t, o.ID).MP.Attempts
	if _, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) { x.MP.CheckedAt = time.Time{} }); err != nil {
		t.Fatal(err)
	}
	log := logOf(t, func() { _ = f.s.paymentCheckTick(t.Context()) })
	second := f.order(t, o.ID).MP.Attempts
	if len(first) != 1 || len(second) != 1 || !second[0].LastSeenAt.Equal(first[0].LastSeenAt) || log != "" {
		t.Fatalf("%+v\n%+v\n%s", first, second, log)
	}
}

// O aviso assinado manda: a consulta não apaga o que ele gravou, não volta um
// resultado final para provisório, e não passa por cima de um aviso mais novo.
func TestCheckDoesNotOverwriteNotice(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	f.gw.payments[5] = cardPayment(5, o.ID, "in_process", "pending_review_manual", 2)
	_ = logOf(t, func() { f.webhook(t, "5", testWebhookSecret) })
	if _, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) { x.ExpiresAt = time.Now().Add(-5 * time.Minute) }); err != nil {
		t.Fatal(err)
	}
	f.answer(mercadopago.PaymentResult{ID: 5, Status: "rejected", StatusDetail: "cc_rejected_high_risk", CreatedAt: mpTime})
	_ = logOf(t, func() { _ = f.s.paymentCheckTick(t.Context()) })
	a := f.order(t, o.ID).MP.Attempts
	if len(a) != 1 || a[0].Status != "rejected" || a[0].Installments != 2 || a[0].Method != "master" || a[0].AmountBRL != 512 {
		t.Fatalf("tentativa = %+v", a)
	}

	now := time.Now()
	mp := orders.MP{}
	mp.RecordAttempt(orders.PaymentAttempt{PaymentID: 1, Status: "rejected"}, now)
	if mp.RecordFound(orders.PaymentAttempt{PaymentID: 1, Status: "pending"}, now.Add(time.Second), now.Add(time.Second)) {
		t.Error("resultado final voltou a provisório")
	}
	if mp.RecordFound(orders.PaymentAttempt{PaymentID: 1, Status: "approved"}, now.Add(-time.Second), now) {
		t.Error("passou por cima de um aviso mais novo que a pergunta")
	}
	if mp.Attempts[0].Status != "rejected" {
		t.Errorf("%+v", mp.Attempts)
	}
}

func TestPaymentCheckDue(t *testing.T) {
	now := time.Now()
	base := orders.Order{ID: "x", Status: orders.StatusPending, MP: orders.MP{PreferenceID: "p"}}
	cases := []struct {
		name    string
		ago     time.Duration // quanto tempo faz que venceu
		checked time.Duration // quanto tempo faz que o Mercado Pago respondeu (0 = nunca)
		mut     func(*orders.Order)
		want    bool
	}{
		{"ainda vale", -time.Minute, 0, nil, false},
		{"venceu agora", time.Minute, 0, nil, false},
		{"passou 2 min", 3 * time.Minute, 0, nil, true},
		{"já respondeu", 10 * time.Minute, 7 * time.Minute, nil, false},
		{"segunda vez, 30 min", 31 * time.Minute, 28 * time.Minute, nil, true},
		{"terceira vez, 6 h", 6*time.Hour + time.Minute, 5 * time.Hour, nil, true},
		{"depois da terceira", 10 * time.Hour, 3 * time.Hour, nil, false},
		{"antigo, 72 h", 73 * time.Hour, 0, nil, false},
		{"pago", 10 * time.Minute, 0, func(o *orders.Order) { o.Status = orders.StatusPaid }, false},
		// G917: o recusado segue a regra do cancelado.
		{"recusado", 10 * time.Minute, 0, func(o *orders.Order) { o.Status = orders.StatusFailed }, true},
		{"recusado, link ainda vale", -time.Minute, 0, func(o *orders.Order) { o.Status = orders.StatusFailed }, false},
		{"recusado, venceu agora", time.Minute, 0, func(o *orders.Order) { o.Status = orders.StatusFailed }, false},
		{"recusado, já respondeu", 10 * time.Minute, 7 * time.Minute, func(o *orders.Order) { o.Status = orders.StatusFailed }, false},
		{"recusado, segunda vez", 31 * time.Minute, 28 * time.Minute, func(o *orders.Order) { o.Status = orders.StatusFailed }, true},
		{"recusado, antigo", 73 * time.Hour, 0, func(o *orders.Order) { o.Status = orders.StatusFailed }, false},
		{"recusado sem link", 10 * time.Minute, 0, func(o *orders.Order) { o.Status = orders.StatusFailed; o.MP.PreferenceID = "" }, false},
		{"recusado com aprovado (valor diferente)", 10 * time.Minute, 0, func(o *orders.Order) {
			o.Status = orders.StatusFailed
			o.MP.Status = "approved"
		}, false},
		{"recusado com aprovado nas tentativas", 10 * time.Minute, 0, func(o *orders.Order) {
			o.Status = orders.StatusFailed
			o.MP.Attempts = []orders.PaymentAttempt{{PaymentID: 8, Status: "approved"}}
		}, false},
		{"recusado já pago", 10 * time.Minute, 0, func(o *orders.Order) { o.Status = orders.StatusFailed; o.PaidAt = now.Add(-time.Hour) }, false},
		{"cancelado", 10 * time.Minute, 0, func(o *orders.Order) { o.Status = orders.StatusCancelled }, true},
		{"cancelado, link ainda vale", -time.Minute, 0, func(o *orders.Order) { o.Status = orders.StatusCancelled }, false},
		{"cancelado, já respondeu", 10 * time.Minute, 7 * time.Minute, func(o *orders.Order) { o.Status = orders.StatusCancelled }, false},
		{"cancelado, antigo", 73 * time.Hour, 0, func(o *orders.Order) { o.Status = orders.StatusCancelled }, false},
		{"cancelado sem link", 10 * time.Minute, 0, func(o *orders.Order) { o.Status = orders.StatusCancelled; o.MP.PreferenceID = "" }, false},
		{"cancelado com aprovado", 10 * time.Minute, 0, func(o *orders.Order) {
			o.Status = orders.StatusCancelled
			o.MP.Attempts = []orders.PaymentAttempt{{PaymentID: 8, Status: "approved"}}
		}, false},
		{"cancelado já pago", 10 * time.Minute, 0, func(o *orders.Order) { o.Status = orders.StatusCancelled; o.PaidAt = now.Add(-time.Hour) }, false},
		{"oversold", 10 * time.Minute, 0, func(o *orders.Order) { o.Status = orders.StatusOversold }, false},
		{"sem link de pagamento", 10 * time.Minute, 0, func(o *orders.Order) { o.MP.PreferenceID = "" }, false},
	}
	for _, c := range cases {
		o := base
		o.ExpiresAt = now.Add(-c.ago)
		if c.checked > 0 {
			o.MP.CheckedAt = now.Add(-c.checked)
		}
		if c.mut != nil {
			c.mut(&o)
		}
		if got := paymentCheckDue(o, now); got != c.want {
			t.Errorf("%s: %v, quer %v", c.name, got, c.want)
		}
	}
}

// Aviso com assinatura errada: segue 401, nada muda, e o log leva só o número e a hora.
func TestRefusedNoticeLogsOnlyNumberAndTime(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	f.gw.payments[123] = cardPayment(123, o.ID, "approved", "accredited", 1)
	log := logOf(t, func() {
		if rec := f.webhook(t, "123", "segredo-errado"); rec.Code != http.StatusUnauthorized {
			t.Errorf("código %d", rec.Code)
		}
	})
	if !strings.Contains(log, "aviso recusado (401): pagamento 123 às 20") || strings.Count(log, "\n") != 1 || strings.Contains(log, "segredo") || strings.Contains(log, o.ID) {
		t.Fatalf("log = %q", log)
	}
	if got := f.order(t, o.ID); got.Status != orders.StatusPending || len(got.MP.Attempts) != 0 {
		t.Fatalf("aviso sem assinatura mudou o pedido: %+v", got.MP)
	}
	// Formato antigo do Mercado Pago (Feed), sem assinatura.
	log = logOf(t, func() {
		if rec := f.do(t, http.MethodPost, "/api/orders/mp-webhook?id=456&topic=payment", map[string]string{"email": "fulano@exemplo.com"}, nil); rec.Code != http.StatusUnauthorized {
			t.Errorf("código %d", rec.Code)
		}
	})
	if !strings.Contains(log, "pagamento 456 às") || strings.Contains(log, "exemplo.com") {
		t.Fatalf("log = %q", log)
	}
	// Texto no lugar do número (inclusive quebra de linha forjada) não vai para o log.
	log = logOf(t, func() {
		f.do(t, http.MethodPost, "/api/orders/mp-webhook?topic=payment&id=1%0A%5BCHECKOUT%5D+falso", nil, nil)
		f.do(t, http.MethodPost, "/api/orders/mp-webhook?topic=payment&id=-5", nil, nil)
	})
	if strings.Contains(log, "falso") || strings.Count(log, "sem número") != 2 || strings.Count(log, "\n") != 2 {
		t.Fatalf("log = %q", log)
	}
}

func TestRefusedNoticeLogIsCapped(t *testing.T) {
	f := checkoutServer(t)
	now := time.Now().Truncate(time.Minute)
	log := logOf(t, func() {
		for range refusedPerMinute + 20 {
			f.s.logRefusedNotice("1", now)
		}
		f.s.logRefusedNotice("2", now.Add(time.Minute))
	})
	if n := strings.Count(log, "\n"); n != refusedPerMinute+1 {
		t.Fatalf("%d linhas", n)
	}
}
