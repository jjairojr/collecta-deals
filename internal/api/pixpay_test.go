package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

const (
	testPixCode = "000201COPIAECOLA"
	testPixQR   = "cXJkZW1lbnRpcmE="
	testPixID   = int64(5001)
)

type pixGatewayFake struct {
	*fakeGateway
	pmu    sync.Mutex
	inputs []mercadopago.PixPaymentInput
	err    error
}

func (g *pixGatewayFake) CreatePixPayment(_ context.Context, in mercadopago.PixPaymentInput) (mercadopago.PixPayment, error) {
	g.pmu.Lock()
	defer g.pmu.Unlock()
	g.inputs = append(g.inputs, in)
	if g.err != nil {
		return mercadopago.PixPayment{}, g.err
	}
	pay := mercadopago.Payment{
		ID: testPixID + int64(len(g.inputs)) - 1, Status: "pending", StatusDetail: "pending_waiting_transfer",
		ExternalReference: in.OrderID, AmountBRL: in.AmountBRL, Method: "pix", Type: "bank_transfer",
	}
	g.set(pay)
	return mercadopago.PixPayment{Payment: pay, Code: testPixCode, QRBase64: testPixQR}, nil
}

func (g *pixGatewayFake) set(pay mercadopago.Payment) {
	g.fakeGateway.mu.Lock()
	defer g.fakeGateway.mu.Unlock()
	g.payments[pay.ID] = pay
}

func (g *pixGatewayFake) move(id int64, status, detail string) {
	g.fakeGateway.mu.Lock()
	defer g.fakeGateway.mu.Unlock()
	p := g.payments[id]
	p.Status, p.StatusDetail = status, detail
	g.payments[id] = p
}

func pixServer(t *testing.T, on bool) (*checkoutFixture, *pixGatewayFake) {
	t.Helper()
	f := checkoutServer(t)
	gw := &pixGatewayFake{fakeGateway: f.gw}
	f.s.Checkout.Gateway = gw
	f.s.Checkout.PixInSite = on
	return f, gw
}

func pixOrderBody() map[string]interface{} {
	b := validOrderBody(2, 25000)
	b["paymentMethod"] = "pix"
	b["deviceId"] = "armor.device"
	return b
}

func (f *checkoutFixture) public(t *testing.T, id string) (publicOrder, string) {
	t.Helper()
	rec := f.do(t, http.MethodGet, "/api/orders/"+id, nil, storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("get: %d %s", rec.Code, rec.Body)
	}
	raw := rec.Body.String()
	var out publicOrder
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		t.Fatal(err)
	}
	return out, raw
}

func (f *checkoutFixture) notify(t *testing.T, id int64) {
	t.Helper()
	if rec := f.webhook(t, strconv.FormatInt(id, 10), testWebhookSecret); rec.Code != http.StatusOK {
		t.Fatalf("aviso: %d %s", rec.Code, rec.Body)
	}
}

func (f *checkoutFixture) expire(t *testing.T, id string) {
	t.Helper()
	past := time.Now().Add(-time.Minute)
	if _, err := f.s.Checkout.Orders.Update(id, func(o *orders.Order) {
		o.ExpiresAt = past
		if o.MP.Pix != nil {
			o.MP.Pix.ExpiresAt = past
		}
	}); err != nil {
		t.Fatal(err)
	}
}

func TestPixInSiteOffKeepsToday(t *testing.T) {
	off, gw := pixServer(t, false)
	rec := off.do(t, http.MethodPost, "/api/orders", pixOrderBody(), storefrontHeaders())
	var reply map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &reply); err != nil || rec.Code != http.StatusOK {
		t.Fatalf("create: %d %v", rec.Code, err)
	}
	id := reply["id"].(string)
	if len(reply) != 5 || reply["initPoint"] != "https://mp.test/"+id || reply["cardForm"] != nil {
		t.Fatalf("resposta = %v", reply)
	}
	if len(gw.inputs) != 0 {
		t.Fatalf("criou Pix com a chave desligada: %v", gw.inputs)
	}
	pub, raw := off.public(t, id)
	if pub.InitPoint != "https://mp.test/"+id || strings.Contains(raw, `"pix"`+":") {
		t.Fatalf("consulta = %s", raw)
	}
	stored, err := json.Marshal(off.order(t, id).MP)
	if err != nil || strings.Contains(string(stored), `"pix"`) {
		t.Fatalf("pedido = %s, %v", stored, err)
	}
	if rec := off.do(t, http.MethodGet, "/api/storefront", nil, nil); strings.Contains(rec.Body.String(), "pixInSite") {
		t.Fatal("o catálogo mudou com a chave desligada")
	}
	again := off.do(t, http.MethodPost, "/api/orders", pixOrderBody(), storefrontHeaders())
	if strings.Contains(again.Body.String(), id) {
		t.Fatal("com a chave desligada, o pedido novo substitui o antigo, como hoje")
	}
}

func TestPixInSiteCreates(t *testing.T) {
	f, gw := pixServer(t, true)
	body := pixOrderBody()
	body["amountBRL"], body["total"] = 1, 1
	out := createCardOrder(t, f, body)
	if out.InitPoint != "https://site.test/pedido/"+out.ID || out.CardForm != nil {
		t.Fatalf("resposta = %+v", out)
	}
	if len(gw.inputs) != 1 {
		t.Fatalf("Pix criados = %d", len(gw.inputs))
	}
	in, o := gw.inputs[0], f.order(t, out.ID)
	if in.AmountBRL != 512 || in.AmountBRL != o.Totals.TotalBRL {
		t.Fatalf("valor = %v, total %v", in.AmountBRL, o.Totals.TotalBRL)
	}
	if !in.ExpiresAt.Equal(o.ExpiresAt) || o.ExpiresAt.Sub(o.CreatedAt) != orders.ReservationTTL {
		t.Fatalf("vencimento = %v, reserva %v", in.ExpiresAt, o.ExpiresAt)
	}
	if in.OrderID != o.ID || in.Number != o.Number || in.IdempotencyKey != o.ID+"-pix" || in.DeviceID != "armor.device" ||
		in.NotificationURL != "https://api.test/api/orders/mp-webhook" || in.Payer.CPF != "52998224725" || in.Address.ZipCode != "04538132" || len(in.Items) != 2 {
		t.Fatalf("entrada = %+v", in)
	}
	if o.Status != orders.StatusPending || o.MP.Status != "pending" || o.MP.Pix == nil || o.MP.Pix.PaymentID != testPixID ||
		o.MP.Pix.Code != testPixCode || o.MP.Pix.QRBase64 != testPixQR || !o.MP.Pix.ExpiresAt.Equal(o.ExpiresAt) {
		t.Fatalf("pedido = %+v", o.MP)
	}
	if rec := f.do(t, http.MethodGet, "/api/storefront", nil, nil); !strings.Contains(rec.Body.String(), `"pixInSite":true`) {
		t.Fatal("o catálogo não avisa que o Pix é no site")
	}
	rec := f.do(t, http.MethodGet, "/api/orders", nil, map[string]string{"X-Admin-Token": "admin"})
	if rec.Code != http.StatusOK || strings.Contains(rec.Body.String(), testPixCode) || strings.Contains(rec.Body.String(), testPixQR) {
		t.Fatalf("a lista do painel leva o código do Pix: %d", rec.Code)
	}
}

func TestPixInSitePublicView(t *testing.T) {
	f, _ := pixServer(t, true)
	id := createCardOrder(t, f, pixOrderBody()).ID
	pub, raw := f.public(t, id)
	if pub.Status != orders.StatusPending || pub.Pix == nil || pub.Pix.Code != testPixCode || pub.Pix.QRBase64 != testPixQR || pub.Pix.PaymentID != testPixID {
		t.Fatalf("pix = %+v", pub.Pix)
	}
	if pub.Pix.SecondsLeft < 7190 || pub.Pix.SecondsLeft > 7200 {
		t.Fatalf("segundos = %d", pub.Pix.SecondsLeft)
	}
	if pub.InitPoint != "" || strings.Contains(raw, "mp.test") {
		t.Fatalf("os dois caminhos à mostra: %s", raw)
	}
	for _, private := range []string{"52998224725", "ana@example.com", "99999", "Souza", "Faria Lima", "04538", "armor"} {
		if strings.Contains(raw, private) {
			t.Fatalf("a consulta pública mostra %q: %s", private, raw)
		}
	}
	if again, _ := f.public(t, id); again.Pix.Code != pub.Pix.Code || again.Pix.PaymentID != pub.Pix.PaymentID {
		t.Fatal("recarregar mostrou outro Pix")
	}
}

func TestPixInSiteRepeatKeepsOne(t *testing.T) {
	f, gw := pixServer(t, true)
	first := createCardOrder(t, f, pixOrderBody())
	if again := createCardOrder(t, f, pixOrderBody()); again.ID != first.ID || again.InitPoint != first.InitPoint {
		t.Fatalf("o mesmo pedido repetido criou outro: %s e %s", first.ID, again.ID)
	}
	if len(gw.inputs) != 1 || len(gw.prefs) != 1 {
		t.Fatalf("Pix = %d, preferências = %d", len(gw.inputs), len(gw.prefs))
	}
	body := pixOrderBody()
	body["lines"] = []map[string]interface{}{{"sku": teachSKU, "qty": 1, "unitCents": 25000}}
	other := createCardOrder(t, f, body)
	if other.ID == first.ID || f.order(t, first.ID).Status != orders.StatusCancelled {
		t.Fatal("carrinho diferente precisa de pedido novo")
	}
	old, _ := f.public(t, first.ID)
	if old.Pix == nil || old.Pix.Code != "" || old.Pix.QRBase64 != "" || old.InitPoint != "" {
		t.Fatalf("pedido substituído ainda mostra como pagar: %+v", old)
	}
	card := cardOrderBody()
	card["lines"] = body["lines"].([]map[string]interface{})
	card["lines"].([]map[string]interface{})[0]["cardCents"] = 27500
	if toCard := createCardOrder(t, f, card); toCard.ID == other.ID {
		t.Fatal("trocar para o cartão devolveu o pedido do Pix")
	}
}

func TestPixInSiteRepeatNearTheEndMakesAnother(t *testing.T) {
	f, _ := pixServer(t, true)
	first := createCardOrder(t, f, pixOrderBody())
	soon := time.Now().Add(5 * time.Minute)
	if _, err := f.s.Checkout.Orders.Update(first.ID, func(o *orders.Order) { o.ExpiresAt, o.MP.Pix.ExpiresAt = soon, soon }); err != nil {
		t.Fatal(err)
	}
	if again := createCardOrder(t, f, pixOrderBody()); again.ID == first.ID {
		t.Fatal("reaproveitou um Pix quase vencido")
	}
}

func captureStdout(t *testing.T, run func()) string {
	t.Helper()
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	old := os.Stdout
	os.Stdout = w
	done := make(chan string)
	go func() {
		var buf bytes.Buffer
		_, _ = io.Copy(&buf, r)
		done <- buf.String()
	}()
	run()
	os.Stdout = old
	_ = w.Close()
	return <-done
}

func TestPixInSiteFailureFallsBack(t *testing.T) {
	f, gw := pixServer(t, true)
	gw.err = errors.New("mercadopago pix: HTTP 500")
	var out createReply
	log := captureStdout(t, func() { out = createCardOrder(t, f, pixOrderBody()) })
	if out.InitPoint != "https://mp.test/"+out.ID {
		t.Fatalf("sem a reserva: %+v", out)
	}
	if !strings.Contains(log, "segue pela página do Mercado Pago") {
		t.Fatalf("log = %s", log)
	}
	pub, raw := f.public(t, out.ID)
	if pub.Status != orders.StatusPending || pub.InitPoint != "https://mp.test/"+out.ID || pub.Pix != nil {
		t.Fatalf("consulta = %s", raw)
	}
}

func TestPixInSiteLogsNothingPrivate(t *testing.T) {
	f, gw := pixServer(t, true)
	log := captureStdout(t, func() {
		id := createCardOrder(t, f, pixOrderBody()).ID
		f.notify(t, testPixID)
		gw.move(testPixID, "approved", "accredited")
		f.notify(t, testPixID)
		f.public(t, id)
	})
	for _, private := range []string{testPixCode, testPixQR, "52998224725", "ana@example.com", "99999", "Souza"} {
		if strings.Contains(log, private) {
			t.Fatalf("o log mostra %q:\n%s", private, log)
		}
	}
}

// Desde o lote 259 (G808) a leitura do pedido também confere o Pix no Mercado Pago
// (pixread_test.go); aqui fica o caminho do aviso, repetido, com 1 baixa só.
func TestPixInSitePaidByNotice(t *testing.T) {
	f, gw := pixServer(t, true)
	id := createCardOrder(t, f, pixOrderBody()).ID
	f.notify(t, testPixID)
	if o := f.order(t, id); o.Status != orders.StatusPending || len(f.soldTrades(t)) != 0 || len(o.MP.Attempts) != 1 {
		t.Fatalf("pendente mudou o pedido: %s, %d tentativas", o.Status, len(o.MP.Attempts))
	}
	gw.move(testPixID, "approved", "accredited")
	f.notify(t, testPixID)
	f.notify(t, testPixID)
	o := f.order(t, id)
	sold := 0
	for _, tr := range f.soldTrades(t) {
		sold += tr.Qty
	}
	if o.Status != orders.StatusPaid || o.PaidAt.IsZero() || sold != 2 {
		t.Fatalf("pedido = %s, vendidos = %d", o.Status, sold)
	}
	pub, _ := f.public(t, id)
	if pub.Status != orders.StatusPaid || pub.InitPoint != "" || pub.Pix == nil || pub.Pix.Code != "" || pub.Pix.QRBase64 != "" || pub.Pix.SecondsLeft != 0 {
		t.Fatalf("pago ainda mostra como pagar: %+v", pub.Pix)
	}
	if next := createCardOrderQty(t, f, 1); next.ID == id {
		t.Fatal("pedido já pago foi reaproveitado")
	}
}

func createCardOrderQty(t *testing.T, f *checkoutFixture, qty int) createReply {
	t.Helper()
	b := pixOrderBody()
	b["lines"] = []map[string]interface{}{{"sku": teachSKU, "qty": qty, "unitCents": 25000}}
	return createCardOrder(t, f, b)
}

func TestPixInSiteCheckByButton(t *testing.T) {
	f, gw := pixServer(t, true)
	id := createCardOrder(t, f, pixOrderBody()).ID
	gw.move(testPixID, "approved", "accredited")
	rec := f.do(t, http.MethodGet, "/api/orders/"+id+"?payment_id="+strconv.FormatInt(testPixID, 10), nil, storefrontHeaders())
	var pub publicOrder
	if err := json.Unmarshal(rec.Body.Bytes(), &pub); err != nil || pub.Status != orders.StatusPaid {
		t.Fatalf("a consulta do botão não achou o pagamento: %s %v", pub.Status, err)
	}
}

func TestPixInSitePendingIsNotRefused(t *testing.T) {
	f, _ := pixServer(t, true)
	t.Setenv(recoveryEnvFlag, "1")
	t.Setenv(recoveryEnvText, "Oi, {nome}! Pedido #{numero}: {link}")
	id := createCardOrder(t, f, pixOrderBody()).ID
	for range 3 {
		f.notify(t, testPixID)
	}
	o := f.order(t, id)
	for _, after := range []time.Duration{0, 20 * time.Minute, time.Hour, 119 * time.Minute} {
		now := o.CreatedAt.Add(after)
		if st := orders.EffectiveStatus(o, now); st != orders.StatusPending {
			t.Fatalf("depois de %v = %s", after, st)
		}
		if _, reason, ok := failedAt(o, now); ok {
			t.Fatalf("depois de %v entrou na recuperação: %s", after, reason)
		}
		if got := recoveryCandidates([]orders.Order{o}, now, false); len(got) != 0 {
			t.Fatalf("depois de %v virou candidato a pedido perdido", after)
		}
		if paymentCheckDue(o, now) {
			t.Fatalf("depois de %v contou como vencido", after)
		}
		if !o.PixPayable(now) {
			t.Fatalf("depois de %v o Pix sumiu", after)
		}
	}
}

func TestPixInSiteExpires(t *testing.T) {
	f, gw := pixServer(t, true)
	id := createCardOrder(t, f, pixOrderBody()).ID
	f.expire(t, id)
	gw.move(testPixID, "cancelled", "expired")
	f.notify(t, testPixID)
	pub, raw := f.public(t, id)
	if pub.Status != orders.StatusExpired || pub.InitPoint != "" || pub.Pix == nil || pub.Pix.Code != "" || pub.Pix.QRBase64 != "" || strings.Contains(raw, testPixCode) {
		t.Fatalf("vencido = %s", raw)
	}
	o := f.order(t, id)
	if _, reason, ok := failedAt(o, time.Now()); !ok || reason != recoveryReasonPix {
		t.Fatalf("motivo = %q, %v", reason, ok)
	}
	if again := createCardOrder(t, f, pixOrderBody()); again.ID == id {
		t.Fatal("pedido vencido foi reaproveitado")
	}
}

func TestPixInSiteExpiredNoticeBeforeTheDeadline(t *testing.T) {
	f, gw := pixServer(t, true)
	id := createCardOrder(t, f, pixOrderBody()).ID
	gw.move(testPixID, "cancelled", "expired")
	f.notify(t, testPixID)
	pub, _ := f.public(t, id)
	if pub.Status != orders.StatusPending || pub.Pix == nil || pub.Pix.Code != "" || pub.InitPoint != "" {
		t.Fatalf("aviso adiantado = %+v", pub)
	}
}

func TestPixInSiteCancelledAtMercadoPago(t *testing.T) {
	f, gw := pixServer(t, true)
	id := createCardOrder(t, f, pixOrderBody()).ID
	gw.move(testPixID, "cancelled", "by_collector")
	f.notify(t, testPixID)
	pub, _ := f.public(t, id)
	if pub.Status != orders.StatusFailed || pub.Pix.Code != "" || pub.InitPoint != "" {
		t.Fatalf("cancelado = %+v", pub)
	}
}

func TestPixInSitePaidAtTheLastMinute(t *testing.T) {
	f, gw := pixServer(t, true)
	id := createCardOrder(t, f, pixOrderBody()).ID
	f.expire(t, id)
	gw.move(testPixID, "approved", "accredited")
	f.notify(t, testPixID)
	if o := f.order(t, id); o.Status != orders.StatusPaid {
		t.Fatalf("pagamento no fim do prazo = %s", o.Status)
	}
}

func TestPixInSiteReminder(t *testing.T) {
	f, gw := pixServer(t, true)
	t.Setenv(recoveryEnvFlag, "1")
	t.Setenv(recoveryEnvText, "Oi, {nome}! Pedido #{numero}: {link}")
	t.Setenv(recoveryEnvPixText, testPixText)
	id := createCardOrder(t, f, pixOrderBody()).ID
	o, err := f.s.Checkout.Orders.Update(id, func(o *orders.Order) {
		o.MP.InitPoint = ""
		o.CreatedAt = recoveryClock.Add(-20 * time.Minute)
		o.ExpiresAt = recoveryClock.Add(100 * time.Minute)
		o.MP.Pix.ExpiresAt = o.ExpiresAt
	})
	if err != nil {
		t.Fatal(err)
	}
	f.s.PostSale.AgentToken = testAgentToken
	f.s.postSale.now = func() time.Time { return recoveryClock }
	if !reminderDue(o, recoveryClock) {
		t.Fatal("o lembrete depende do link do Mercado Pago")
	}
	gw.search = func(_ context.Context, ref string) ([]mercadopago.PaymentResult, error) {
		if ref != id {
			t.Errorf("referência = %s", ref)
		}
		return []mercadopago.PaymentResult{{ID: testPixID, Status: "pending"}}, nil
	}
	list := f.reminderList(t)
	if len(list.Orders) != 1 || list.Orders[0].Reason != recoveryReasonReminder || list.Orders[0].Link != "https://site.test/pedido/"+id {
		t.Fatalf("lista = %+v", list.Orders)
	}
	check := f.reminderCheck(t, id)
	if !check.Send || !strings.Contains(check.Message, "https://site.test/pedido/"+id) || strings.Contains(check.Message, "mp.test") || strings.Contains(check.Message, "mercadopago") {
		t.Fatalf("lembrete = %+v", check)
	}
	gw.move(testPixID, "approved", "accredited")
	if check := f.reminderCheck(t, id); check.Send {
		t.Fatal("lembrou quem já pagou")
	}
}

func TestPixInSiteRecoveryMessageLeadsToTheOrderPage(t *testing.T) {
	f, _ := pixServer(t, true)
	t.Setenv(recoveryEnvFlag, "1")
	t.Setenv(recoveryEnvText, "Oi, {nome}! Pedido #{numero}: {link}")
	id := createCardOrder(t, f, pixOrderBody()).ID
	if _, err := f.s.Checkout.Orders.Update(id, func(o *orders.Order) {
		o.CreatedAt = recoveryClock.Add(-3 * time.Hour)
		o.ExpiresAt = recoveryClock.Add(-time.Hour)
		o.MP.Pix.ExpiresAt = o.ExpiresAt
	}); err != nil {
		t.Fatal(err)
	}
	f.s.PostSale.AgentToken = testAgentToken
	f.s.postSale.now = func() time.Time { return recoveryClock }
	rec := f.do(t, http.MethodGet, "/api/postsale/agent/recovery/orders", nil, agentAuth())
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "https://site.test/pedido/"+id) || strings.Contains(rec.Body.String(), "mp.test") || strings.Contains(rec.Body.String(), testPixCode) {
		t.Fatalf("recuperação = %d %s", rec.Code, rec.Body)
	}
}
