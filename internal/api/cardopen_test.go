package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"opdeals/internal/logx"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

var errNoAnswer = errors.New("mercadopago pagamento: falha de rede")

// cardDesk é um Mercado Pago falso com memória: guarda cada cobrança, e a busca só mostra
// o que já foi indexado.
type cardDesk struct {
	f       *checkoutFixture
	gw      *cardGatewayFake
	id      string
	touches int
	// review é o que a última página lida disse da análise.
	review bool
}

func newCardDesk(t *testing.T) *cardDesk {
	t.Helper()
	f, gw := cardServer(t, true, "APP_USR-pub")
	return &cardDesk{f: f, gw: gw, id: createCardOrder(t, f, cardOrderBody()).ID}
}

func (d *cardDesk) charge(in mercadopago.CardPaymentInput, status string) mercadopago.Payment {
	p := mercadopago.Payment{
		ID: 900 + d.gw.counter, Status: status, StatusDetail: "motivo", ExternalReference: in.OrderID,
		AmountBRL: in.AmountBRL, SiteKey: in.IdempotencyKey, CreatedAt: time.Now(),
	}
	d.put(p)
	return p
}

func (d *cardDesk) put(p mercadopago.Payment) {
	d.gw.mu.Lock()
	defer d.gw.mu.Unlock()
	if d.gw.payments == nil {
		d.gw.payments = map[int64]mercadopago.Payment{}
	}
	d.gw.payments[p.ID] = p
}

// index faz a busca mostrar tudo o que existe agora.
func (d *cardDesk) index() {
	d.gw.mu.Lock()
	defer d.gw.mu.Unlock()
	var list []mercadopago.PaymentResult
	for _, p := range d.gw.payments {
		list = append(list, mercadopago.PaymentResult{ID: p.ID, Status: p.Status, StatusDetail: p.StatusDetail, CreatedAt: p.CreatedAt})
	}
	d.gw.search = func(context.Context, string) ([]mercadopago.PaymentResult, error) { return list, nil }
}

func (d *cardDesk) searchFails() {
	d.gw.mu.Lock()
	defer d.gw.mu.Unlock()
	d.gw.search = func(context.Context, string) ([]mercadopago.PaymentResult, error) { return nil, errors.New("fora") }
}

// answers diz o que acontece com as próximas cobranças; lost perde a resposta.
func (d *cardDesk) answers(status string, lost bool) {
	d.gw.reply = func(in mercadopago.CardPaymentInput) (mercadopago.CardPayment, error) {
		p := d.charge(in, status)
		if lost {
			return mercadopago.CardPayment{}, errNoAnswer
		}
		return mercadopago.CardPayment{Payment: p}, nil
	}
}

// touch é um toque novo em pagar, com outro código de cartão.
func (d *cardDesk) touch(t *testing.T) *httptest.ResponseRecorder {
	t.Helper()
	d.touches++
	return d.f.do(t, http.MethodPost, "/api/orders/"+d.id+"/card", payToken(fmt.Sprintf("toque-%d", d.touches), 1), storefrontHeaders())
}

func (d *cardDesk) order(t *testing.T) orders.Order {
	t.Helper()
	o, err := d.f.s.Checkout.Orders.Get(d.id)
	if err != nil {
		t.Fatal(err)
	}
	return o
}

// age faz o envio em aberto ter começado há by.
func (d *cardDesk) age(t *testing.T, by time.Duration) {
	t.Helper()
	if _, err := d.f.s.Checkout.Orders.Update(d.id, func(o *orders.Order) { o.MP.SiteCardOpen.At = time.Now().Add(-by) }); err != nil {
		t.Fatal(err)
	}
}

func (d *cardDesk) want(t *testing.T, what string, rec *httptest.ResponseRecorder, code int, text string, charges int) {
	t.Helper()
	if rec.Code != code || !strings.Contains(rec.Body.String(), text) || len(d.gw.inputs) != charges {
		t.Fatalf("%s: %d %s, cobranças %d (esperado %d %s, %d)", what, rec.Code, rec.Body.String(), len(d.gw.inputs), code, text, charges)
	}
}

const (
	mayHave  = `"mayHaveCharged":true`
	approved = `"status":"approved"`
)

func TestCardDifferentTouchesTogetherChargeOnce(t *testing.T) {
	d := newCardDesk(t)
	started, release := make(chan struct{}, 10), make(chan struct{})
	d.gw.reply = func(in mercadopago.CardPaymentInput) (mercadopago.CardPayment, error) {
		started <- struct{}{}
		<-release
		return mercadopago.CardPayment{Payment: d.charge(in, "approved")}, nil
	}
	replies := make([]*httptest.ResponseRecorder, 8)
	answered := make(chan struct{}, len(replies))
	var wg sync.WaitGroup
	for i := range replies {
		wg.Go(func() {
			replies[i] = d.f.do(t, http.MethodPost, "/api/orders/"+d.id+"/card", payToken(fmt.Sprintf("aba-%d", i), 1), storefrontHeaders())
			answered <- struct{}{}
		})
	}
	<-started
	// Os outros respondem com a primeira cobrança ainda em andamento.
	for range len(replies) - 1 {
		select {
		case <-answered:
		case <-time.After(5 * time.Second):
			close(release)
			t.Fatal("outro toque ficou esperando ou cobrando")
		}
	}
	close(release)
	wg.Wait()
	paid := 0
	for _, rec := range replies {
		switch {
		case rec.Code == http.StatusOK && strings.Contains(rec.Body.String(), approved):
			paid++
		case rec.Code != http.StatusBadGateway || !strings.Contains(rec.Body.String(), mayHave):
			t.Fatalf("%d %s", rec.Code, rec.Body.String())
		}
	}
	if o := d.order(t); paid != 1 || len(d.gw.inputs) != 1 || o.Status != orders.StatusPaid || o.MP.SiteCardTries != 1 {
		t.Fatalf("aprovadas %d, cobranças %d, pedido %s %+v", paid, len(d.gw.inputs), o.Status, o.MP)
	}
	d.want(t, "depois de pago", d.touch(t), http.StatusOK, approved, 1)
}

func TestCardNewTouchAfterLostAnswer(t *testing.T) {
	t.Run("cobrou e a busca demora a mostrar", func(t *testing.T) {
		d := newCardDesk(t)
		d.answers("approved", true)
		d.want(t, "sem resposta", d.touch(t), http.StatusBadGateway, mayHave, 1)
		d.want(t, "busca ainda vazia", d.touch(t), http.StatusBadGateway, mayHave, 1)
		d.age(t, cardOpenHold-time.Second)
		d.want(t, "quase no prazo", d.touch(t), http.StatusBadGateway, mayHave, 1)
		d.index()
		d.want(t, "busca mostrou", d.touch(t), http.StatusOK, approved, 1)
		if o := d.order(t); o.Status != orders.StatusPaid || o.MP.PaymentID != 901 || len(d.f.soldTrades(t)) == 0 {
			t.Fatalf("pedido %s %+v", o.Status, o.MP)
		}
	})
	t.Run("recusado", func(t *testing.T) {
		d := newCardDesk(t)
		d.answers("rejected", true)
		d.want(t, "sem resposta", d.touch(t), http.StatusBadGateway, mayHave, 1)
		d.index()
		d.answers("approved", false)
		d.want(t, "outro cartão", d.touch(t), http.StatusOK, approved, 2)
		if o := d.order(t); o.Status != orders.StatusPaid || len(o.MP.Attempts) != 2 {
			t.Fatalf("pedido %s %+v", o.Status, o.MP.Attempts)
		}
	})
	t.Run("a recusa de outro pagamento não solta", func(t *testing.T) {
		d := newCardDesk(t)
		d.answers("approved", true)
		d.touch(t)
		d.gw.payments = nil
		d.put(mercadopago.Payment{ID: 5, Status: "rejected", ExternalReference: d.id})
		d.index()
		d.want(t, "recusa da página do Mercado Pago", d.touch(t), http.StatusBadGateway, mayHave, 1)
	})
	t.Run("não chegou lá", func(t *testing.T) {
		d := newCardDesk(t)
		d.gw.reply = func(mercadopago.CardPaymentInput) (mercadopago.CardPayment, error) {
			return mercadopago.CardPayment{}, errNoAnswer
		}
		d.touch(t)
		d.age(t, cardOpenHold)
		d.searchFails()
		d.want(t, "prazo vencido sem consulta", d.touch(t), http.StatusBadGateway, mayHave, 1)
		d.index()
		d.answers("approved", false)
		d.want(t, "prazo vencido e nada lá", d.touch(t), http.StatusOK, approved, 2)
	})
	t.Run("em análise segura depois do prazo", func(t *testing.T) {
		for _, status := range []string{"in_process", "pending", "authorized", "situação nova"} {
			d := newCardDesk(t)
			d.answers(status, true)
			d.touch(t)
			d.age(t, 2*cardOpenHold)
			d.index()
			d.want(t, status, d.touch(t), http.StatusBadGateway, mayHave, 1)
		}
	})
	t.Run("a busca mostra em análise e a leitura falha", func(t *testing.T) {
		d := newCardDesk(t)
		d.answers("in_process", true)
		d.touch(t)
		d.age(t, 2*cardOpenHold)
		d.index()
		clear(d.gw.payments)
		d.want(t, "sem leitura", d.touch(t), http.StatusBadGateway, mayHave, 1)
	})
	t.Run("nem saiu daqui", func(t *testing.T) {
		d := newCardDesk(t)
		d.gw.reply = func(mercadopago.CardPaymentInput) (mercadopago.CardPayment, error) {
			return mercadopago.CardPayment{}, mercadopago.ErrNotCharged
		}
		d.want(t, "sem conexão", d.touch(t), http.StatusBadGateway, `"mayHaveCharged":false`, 1)
		d.answers("approved", false)
		d.want(t, "tenta de novo na hora", d.touch(t), http.StatusOK, approved, 2)
	})
}

// O servidor cai com a cobrança no Mercado Pago: quem sobe lê o envio em aberto do disco.
func TestCardOpenSendSurvivesRestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "orders.json")
	f, gw := cardServer(t, true, "APP_USR-pub")
	disk := func() *orders.Store { return orders.NewStore(path, logx.New(io.Discard)) }
	f.s.Checkout.Orders = disk()
	d := &cardDesk{f: f, gw: gw, id: createCardOrder(t, f, cardOrderBody()).ID}
	var saved orders.Order
	d.gw.reply = func(in mercadopago.CardPaymentInput) (mercadopago.CardPayment, error) {
		d.charge(in, "approved")
		saved, _ = disk().Get(d.id)
		return mercadopago.CardPayment{}, errNoAnswer
	}
	d.touch(t)
	if saved.MP.SiteCardOpen == nil || saved.MP.SiteCardOpen.Key != cardKey(d.id, "toque-1") {
		t.Fatalf("no disco durante a cobrança: %+v", saved.MP)
	}
	f.s.cards.sent, f.s.Checkout.Orders = nil, disk()
	d.want(t, "outro toque", d.touch(t), http.StatusBadGateway, mayHave, 1)
	d.index()
	d.touches = 0
	d.want(t, "o mesmo toque", d.touch(t), http.StatusOK, approved, 1)
}

func TestCardRefusalStillRetriesUpToTheLimit(t *testing.T) {
	d := newCardDesk(t)
	d.answers("rejected", false)
	for i := range maxSiteCardTries - 1 {
		d.want(t, "recusa", d.touch(t), http.StatusOK, `"rejected"`, i+1)
		d.index()
	}
	if o := d.order(t); o.MP.SiteCardOpen != nil || o.Status != orders.StatusFailed {
		t.Fatalf("recusado ficou em aberto: %s %+v", o.Status, o.MP)
	}
	d.answers("approved", true)
	d.want(t, "última, sem resposta", d.touch(t), http.StatusBadGateway, mayHave, maxSiteCardTries)
	// O limite manda pagar na página do Mercado Pago: com um envio em aberto, não pode.
	d.want(t, "acima do limite, em aberto", d.touch(t), http.StatusBadGateway, mayHave, maxSiteCardTries)
	d.index()
	d.want(t, "cobrança achada", d.touch(t), http.StatusOK, approved, maxSiteCardTries)
}

// O banco pede a confirmação (3DS): enquanto ela não termina, outro cartão não cobra.
func TestCardPendingPaymentHoldsUntilRefused(t *testing.T) {
	d := newCardDesk(t)
	d.answers("pending", false)
	d.want(t, "confirmação do banco", d.touch(t), http.StatusOK, `"pending"`, 1)
	d.want(t, "outro cartão", d.touch(t), http.StatusBadGateway, mayHave, 1)
	// Sem a chave nos dados extras, o número do pagamento basta.
	d.put(mercadopago.Payment{ID: 901, Status: "rejected", ExternalReference: d.id})
	d.answers("approved", false)
	d.want(t, "banco recusou", d.touch(t), http.StatusOK, approved, 2)
}

func TestCardLooksForPaymentMadeOnMercadoPagoPage(t *testing.T) {
	t.Run("aprovado lá", func(t *testing.T) {
		d := newCardDesk(t)
		d.put(mercadopago.Payment{ID: 5, Status: "approved", ExternalReference: d.id, AmountBRL: 562})
		d.index()
		d.want(t, "cartão no site", d.touch(t), http.StatusOK, approved, 0)
		if o := d.order(t); o.Status != orders.StatusPaid || o.MP.PaymentID != 5 || o.MP.SiteCardTries != 0 {
			t.Fatalf("pedido %s %+v", o.Status, o.MP)
		}
	})
	t.Run("em análise lá", func(t *testing.T) {
		d := newCardDesk(t)
		d.put(mercadopago.Payment{ID: 5, Status: "in_process", ExternalReference: d.id})
		d.index()
		d.want(t, "cartão no site", d.touch(t), http.StatusBadGateway, mayHave, 0)
	})
	t.Run("pagamento de outro pedido não conta", func(t *testing.T) {
		d := newCardDesk(t)
		d.put(mercadopago.Payment{ID: 5, Status: "approved", ExternalReference: "outro", AmountBRL: 562})
		d.index()
		d.want(t, "cartão no site", d.touch(t), http.StatusOK, approved, 1)
	})
	t.Run("busca fora do ar, sem envio em aberto", func(t *testing.T) {
		d := newCardDesk(t)
		d.searchFails()
		d.want(t, "cartão no site", d.touch(t), http.StatusOK, approved, 1)
	})
}

// back põe o envio em aberto, e o pedido, no passado.
func (d *cardDesk) back(t *testing.T, by time.Duration) {
	t.Helper()
	if _, err := d.f.s.Checkout.Orders.Update(d.id, func(o *orders.Order) {
		o.ExpiresAt = o.ExpiresAt.Add(-by)
		if open := o.MP.SiteCardOpen; open != nil {
			open.At = open.At.Add(-by)
			if !open.CheckedAt.IsZero() {
				open.CheckedAt = open.CheckedAt.Add(-by)
			}
		}
	}); err != nil {
		t.Fatal(err)
	}
}

// page é o que a página do pedido recebe.
func (d *cardDesk) page(t *testing.T) (status orders.Status, cardOpen bool) {
	t.Helper()
	var out struct {
		Status     orders.Status
		CardOpen   *bool
		CardReview bool
	}
	body := d.f.do(t, http.MethodGet, "/api/orders/"+d.id, nil, storefrontHeaders()).Body
	if err := json.Unmarshal(body.Bytes(), &out); err != nil || out.CardOpen == nil {
		t.Fatalf("página: %v %s", err, body)
	}
	d.review = out.CardReview
	return out.Status, *out.CardOpen
}

func (d *cardDesk) wantPage(t *testing.T, what string, status orders.Status, open bool) {
	t.Helper()
	if s, o := d.page(t); s != status || o != open {
		t.Fatalf("%s: %s, em aberto %v (esperado %s, %v)", what, s, o, status, open)
	}
}

// A primeira foi recusada; a segunda vai ao banco ou fica em análise e também é recusada.
// Com o 110, o segundo envio volta a reservar: o pedido fica pendente até a resposta.
func TestCardPageIsFreedByTheRefusalOfTheLastSend(t *testing.T) {
	for _, status := range []string{"pending", "in_process"} {
		t.Run(status, func(t *testing.T) {
			d := newCardDesk(t)
			d.answers("rejected", false)
			d.touch(t)
			d.wantPage(t, "primeira recusada", orders.StatusFailed, false)
			d.answers(status, false)
			d.touch(t)
			d.wantPage(t, "segunda sem resposta", orders.StatusPending, true)
			if d.review != (status == "in_process") {
				t.Fatalf("%s: em análise %v", status, d.review)
			}
			d.notice(t, mercadopago.Payment{ID: 901, Status: "rejected", ExternalReference: d.id})
			d.wantPage(t, "aviso repetido da primeira", orders.StatusPending, true)
			d.notice(t, mercadopago.Payment{ID: 902, Status: "rejected", ExternalReference: d.id})
			d.wantPage(t, "segunda recusada", orders.StatusFailed, false)
			if d.review {
				t.Fatal("recusado e em análise")
			}
			d.answers("approved", false)
			d.want(t, "terceira", d.touch(t), http.StatusOK, approved, 3)
			d.wantPage(t, "paga", orders.StatusPaid, false)
		})
	}
}

// notice é o aviso do Mercado Pago.
func (d *cardDesk) notice(t *testing.T, p mercadopago.Payment) {
	t.Helper()
	d.put(p)
	if err := d.f.s.applyPayment(t.Context(), p); err != nil {
		t.Fatal(err)
	}
}

// Sem outro envio e sem aviso, o servidor pergunta sozinho, bem antes de o pedido vencer.
func TestOpenCardIsCheckedBeforeTheOrderExpires(t *testing.T) {
	for _, tc := range []struct {
		status string
		want   orders.Status
	}{{"approved", orders.StatusPaid}, {"rejected", orders.StatusFailed}} {
		t.Run(tc.status, func(t *testing.T) {
			d := newCardDesk(t)
			d.answers(tc.status, true)
			d.touch(t)
			d.index()
			d.tick(t)
			d.wantPage(t, "envio ainda em andamento", orders.StatusPending, true)
			d.back(t, cardTimeout)
			d.tick(t)
			d.wantPage(t, "um minuto depois", tc.want, false)
			if o := d.order(t); len(d.gw.inputs) != 1 || time.Until(o.ExpiresAt) < time.Hour {
				t.Fatalf("cobranças %d, vence em %s", len(d.gw.inputs), time.Until(o.ExpiresAt))
			}
		})
	}
}

func (d *cardDesk) tick(t *testing.T) {
	t.Helper()
	_ = d.f.s.paymentCheckTick(t.Context())
}

func TestExpiredOrderKeepsTheOpenCardUntilTheAnswer(t *testing.T) {
	expired := func(t *testing.T, status string) *cardDesk {
		d := newCardDesk(t)
		d.answers(status, true)
		d.touch(t)
		d.searchFails()
		d.back(t, orders.ReservationTTL+time.Minute)
		d.tick(t)
		d.wantPage(t, "venceu sem consulta", orders.StatusExpired, true)
		d.back(t, time.Hour)
		return d
	}
	t.Run("tinha cobrado", func(t *testing.T) {
		d := expired(t, "approved")
		d.index()
		d.tick(t)
		d.wantPage(t, "consulta", orders.StatusPaid, false)
		if len(d.f.soldTrades(t)) == 0 {
			t.Fatal("estoque não baixou")
		}
	})
	t.Run("em análise", func(t *testing.T) {
		d := expired(t, "in_process")
		if d.review {
			t.Fatal("disse que está em análise sem saber")
		}
		d.index()
		d.tick(t)
		d.wantPage(t, "consulta", orders.StatusExpired, true)
		if !d.review {
			t.Fatal("a página não diz que está em análise")
		}
	})
	t.Run("nada lá", func(t *testing.T) {
		d := expired(t, "approved")
		clear(d.gw.payments)
		d.index()
		d.tick(t)
		d.wantPage(t, "consulta", orders.StatusExpired, false)
	})
	// Com o 115, pedido novo do mesmo comprador não cancela este; a loja ainda pode cancelar.
	t.Run("cancelado pela loja", func(t *testing.T) {
		d := newCardDesk(t)
		d.answers("approved", true)
		d.touch(t)
		if rec := d.f.do(t, http.MethodPatch, "/api/orders/"+d.id, map[string]string{"status": "cancelled"}, adminHeaders); rec.Code != http.StatusOK {
			t.Fatalf("cancelar: %d %s", rec.Code, rec.Body.String())
		}
		d.wantPage(t, "cancelado", orders.StatusCancelled, true)
	})
}

// Cobrado com o valor errado: o caso é da loja, e a página não oferece pagar de novo.
func TestOpenCardWithWrongAmountStaysOpen(t *testing.T) {
	d := newCardDesk(t)
	d.gw.reply = func(in mercadopago.CardPaymentInput) (mercadopago.CardPayment, error) {
		in.AmountBRL = 1
		d.charge(in, "approved")
		return mercadopago.CardPayment{}, errNoAnswer
	}
	d.touch(t)
	d.index()
	d.back(t, cardOpenHold)
	d.tick(t)
	d.wantPage(t, "valor errado", orders.StatusFailed, true)
	notes, checked := d.order(t).Notes, d.order(t).MP.SiteCardOpen.CheckedAt
	if notes == "" || checked.IsZero() {
		t.Fatalf("anotação %q, consulta %s", notes, checked)
	}
	d.back(t, 10*time.Minute)
	d.tick(t)
	if o := d.order(t); o.Notes != notes {
		t.Fatalf("repetiu a anotação: %s", o.Notes)
	}
}

func TestReviewIsOnlyAboutTheOpenSend(t *testing.T) {
	o := orders.Order{Status: orders.StatusPending, MP: orders.MP{Status: "in_process"}}
	if publicView(o, time.Now(), nil).CardReview {
		t.Fatal("análise sem envio em aberto")
	}
}

func TestOpenCardChecksAreSpaced(t *testing.T) {
	now := time.Now()
	order := func(age, checked time.Duration) orders.Order {
		o := orders.Order{Status: orders.StatusFailed, MP: orders.MP{SiteCardOpen: &orders.SiteCardSend{Key: "k", At: now.Add(-age)}}}
		if checked > 0 {
			o.MP.SiteCardOpen.CheckedAt = now.Add(-checked)
		}
		return o
	}
	for _, tc := range []struct {
		what         string
		age, checked time.Duration
		want         bool
	}{
		{"em andamento", cardTimeout - time.Second, 0, false},
		{"primeira", cardTimeout, 0, true},
		{"logo depois", 3 * time.Minute, 50 * time.Second, false},
		{"um minuto depois", 3 * time.Minute, time.Minute, true},
		{"8 horas, há 1 hora", 8 * time.Hour, time.Hour, false},
		{"8 horas, há 2 horas", 8 * time.Hour, 2 * time.Hour, true},
		{"velho demais", paymentCheckMaxAge + time.Minute, 0, false},
	} {
		if got := openCardDue(order(tc.age, tc.checked), now); got != tc.want {
			t.Errorf("%s: %v", tc.what, got)
		}
	}
	paid := order(time.Hour, 0)
	paid.Status = orders.StatusPaid
	if openCardDue(paid, now) || openCardDue(orders.Order{Status: orders.StatusPending}, now) {
		t.Error("consultou pedido pago ou sem envio em aberto")
	}
}

// A mensagem de recuperação convida a comprar de novo: não vai com um envio em aberto.
func TestRecoverySkipsOpenCard(t *testing.T) {
	now := time.Now()
	o := orders.Order{Status: orders.StatusFailed, UpdatedAt: now}
	if _, _, ok := failedAt(o, now); !ok {
		t.Fatal("recusado sem envio em aberto é candidato")
	}
	o.MP.SiteCardOpen = &orders.SiteCardSend{Key: "k", At: now}
	if _, _, ok := failedAt(o, now); ok {
		t.Fatal("entrou com envio em aberto")
	}
}
