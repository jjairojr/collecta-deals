package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"opdeals/internal/orders"
	"opdeals/internal/shipping"
)

// Lote 227 (G719): o rastreio que falha de vez não fica gravado como entregue.

func (f *postSaleFixture) order(t *testing.T, id string) orders.Order {
	t.Helper()
	o, err := f.s.Checkout.Orders.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	return o
}

// trackingItem tira da fila o único aviso de rastreio e devolve o id dele.
func (f *postSaleFixture) trackingItem(t *testing.T) string {
	t.Helper()
	items := f.claim(t).Items
	if len(items) != 1 || items[0].Kind != "tracking" {
		t.Fatalf("fila = %+v", items)
	}
	return items[0].ID
}

func (f *postSaleFixture) trackingFailed(t *testing.T, item, text string, permanent bool) {
	t.Helper()
	rec := f.agentPost(t, "/api/postsale/agent/outbox/"+item+"/failed", map[string]any{"error": text, "permanent": permanent})
	if rec.Code != http.StatusOK {
		t.Fatalf("falha = %d %s", rec.Code, rec.Body.String())
	}
}

func (f *postSaleFixture) trackingDelivered(t *testing.T, item string) {
	t.Helper()
	if rec := f.agentPost(t, "/api/postsale/agent/outbox/"+item+"/delivered", nil); rec.Code != http.StatusOK {
		t.Fatalf("entrega = %d %s", rec.Code, rec.Body.String())
	}
}

func (f *postSaleFixture) setTracking(t *testing.T, id, code string) {
	t.Helper()
	if rec := f.do(t, http.MethodPatch, "/api/orders/"+id, map[string]string{"trackingCode": code}, admin()); rec.Code != http.StatusOK {
		t.Fatalf("trocar código = %d %s", rec.Code, rec.Body.String())
	}
}

// panelFailure é o que a lista de pedidos do painel recebe.
func (f *postSaleFixture) panelFailure(t *testing.T, id string) *orders.TrackingFailure {
	t.Helper()
	for _, o := range decodeBody[[]orders.Order](t, f.do(t, http.MethodGet, "/api/orders", nil, admin())) {
		if o.ID == id {
			return o.TrackingFailure
		}
	}
	t.Fatalf("pedido %s fora da lista", id)
	return nil
}

func TestLote227PermanentFailureIsNotDelivery(t *testing.T) {
	f := openBotServer(t)
	o := f.shippedOrder(t, "BR1")
	item := f.trackingItem(t)
	out := captureStdout(t, func() { f.trackingFailed(t, item, "número sem WhatsApp: "+clientText, true) })
	noClientData(t, "log", out)

	got := f.order(t, o.ID)
	want := orders.TrackingFailure{Code: "BR1", At: f.now, Reason: orders.TrackingNoWhatsApp}
	if got.TrackingFailure == nil || got.TrackingFailure.Code != want.Code || got.TrackingFailure.Reason != want.Reason || !got.TrackingFailure.At.Equal(want.At) {
		t.Fatalf("gravado = %+v; quero %+v", got.TrackingFailure, want)
	}
	raw, err := json.Marshal(got.TrackingFailure)
	if err != nil {
		t.Fatal(err)
	}
	noClientData(t, "pedido", string(raw)+got.Notes)
	if got.Status != orders.StatusShipped {
		t.Errorf("status = %s", got.Status)
	}
	if p := f.panelFailure(t, o.ID); p == nil || p.Reason != want.Reason {
		t.Errorf("painel = %+v", p)
	}

	// Nada volta à fila sozinho, e a falha repetida não muda a hora nem o motivo.
	f.now = f.now.Add(31 * time.Minute)
	if again := f.claim(t).Items; len(again) != 0 {
		t.Errorf("voltou à fila: %+v", again)
	}
	f.trackingFailed(t, item, "travou", true)
	if again := f.order(t, o.ID).TrackingFailure; again == nil || !again.At.Equal(want.At) || again.Reason != want.Reason {
		t.Errorf("falha repetida = %+v", again)
	}

	// Um aviso que deu certo depois apaga a falha.
	f.trackingDelivered(t, item)
	if got := f.order(t, o.ID); got.TrackingFailure != nil || got.TrackingNotified != "BR1" {
		t.Errorf("depois da entrega = %+v %q", got.TrackingFailure, got.TrackingNotified)
	}
}

func TestLote227TemporaryFailureThenDelivery(t *testing.T) {
	f := openBotServer(t)
	o := f.shippedOrder(t, "BR1")
	f.trackingFailed(t, f.trackingItem(t), "número sem WhatsApp", false)
	if got := f.order(t, o.ID); got.TrackingFailure != nil || got.TrackingNotified != "" {
		t.Fatalf("falha passageira = %+v %q", got.TrackingFailure, got.TrackingNotified)
	}
	f.now = f.now.Add(31 * time.Minute)
	item := f.trackingItem(t)
	f.trackingDelivered(t, item)
	// Falha que chega atrasada, depois da entrega, não desmente a entrega.
	f.trackingFailed(t, item, "número sem WhatsApp", true)
	if got := f.order(t, o.ID); got.TrackingFailure != nil || got.TrackingNotified != "BR1" {
		t.Errorf("entregue = %+v %q", got.TrackingFailure, got.TrackingNotified)
	}
}

func TestLote227NewCodeEndsTheWarning(t *testing.T) {
	f := openBotServer(t)
	o := f.shippedOrder(t, "BR1")
	old := f.trackingItem(t)
	f.trackingFailed(t, old, "número inválido", true)

	// Arrumar espaço ou maiúscula não é código novo: o cliente continua sem o aviso.
	f.setTracking(t, o.ID, "br 1")
	if p := f.panelFailure(t, o.ID); p == nil || p.Reason != orders.TrackingInvalidNumber {
		t.Errorf("mesmo código = %+v", p)
	}

	f.setTracking(t, o.ID, "BR2")
	if p := f.panelFailure(t, o.ID); p != nil {
		t.Errorf("código novo = %+v", p)
	}
	// A falha do código antigo, atrasada, não vale para o novo.
	f.trackingFailed(t, old, "número inválido", true)
	if p := f.panelFailure(t, o.ID); p != nil {
		t.Errorf("falha do código antigo = %+v", p)
	}

	// Voltou ao código que falhou antes de o novo ser avisado: a falha vale de novo.
	f.setTracking(t, o.ID, "BR1")
	if p := f.panelFailure(t, o.ID); p == nil {
		t.Error("voltou ao código que falhou e o painel não avisa")
	}

	f.setTracking(t, o.ID, "BR2")
	f.now = f.now.Add(31 * time.Minute)
	f.trackingDelivered(t, f.trackingItem(t))
	if got := f.order(t, o.ID); got.TrackingFailure != nil || got.TrackingNotified != "BR2" {
		t.Errorf("código novo entregue = %+v %q", got.TrackingFailure, got.TrackingNotified)
	}
}

func TestLote227OldOrderClaimsNothing(t *testing.T) {
	f := openBotServer(t)
	o := f.shippedOrder(t, "BR1")
	if _, err := f.s.Checkout.Orders.Update(o.ID, func(o *orders.Order) { o.TrackingNotified = "BR1" }); err != nil {
		t.Fatal(err)
	}
	if p := f.panelFailure(t, o.ID); p != nil {
		t.Errorf("pedido antigo = %+v", p)
	}
	if items := f.claim(t).Items; len(items) != 0 {
		t.Errorf("pedido antigo na fila: %+v", items)
	}
}

func TestLote227PickupWithoutCode(t *testing.T) {
	f := openBotServer(t)
	o := f.shippedOrder(t, "")
	if _, err := f.s.Checkout.Orders.Update(o.ID, func(o *orders.Order) { o.Shipping.ServiceID = shipping.PickupServiceID }); err != nil {
		t.Fatal(err)
	}
	if items := f.claim(t).Items; len(items) != 0 {
		t.Errorf("retirada na fila: %+v", items)
	}
	if p := f.panelFailure(t, o.ID); p != nil {
		t.Errorf("retirada = %+v", p)
	}
}

// O WhatsApp oficial só grava o que chegou: a falha dele tenta de novo, como antes.
func TestLote227OfficialWhatsAppDeliveryClearsTheFailure(t *testing.T) {
	f := postSaleServer(t)
	o := f.shippedOrder(t, "BR2")
	if _, err := f.s.Checkout.Orders.Update(o.ID, func(o *orders.Order) {
		o.TrackingNotified = "BR1"
		o.TrackingFailure = &orders.TrackingFailure{Code: "BR1", At: f.now, Reason: orders.TrackingOtherReason}
	}); err != nil {
		t.Fatal(err)
	}
	f.s.postSaleTick(t.Context())
	if got := f.order(t, o.ID); got.TrackingNotified != "BR2" || got.TrackingFailure != nil {
		t.Errorf("depois do envio oficial = %q %+v", got.TrackingNotified, got.TrackingFailure)
	}
}

func TestLote227CustomerNeverSeesTheFailure(t *testing.T) {
	f := openBotServer(t)
	o := f.shippedOrder(t, "BR1")
	f.trackingFailed(t, f.trackingItem(t), "número sem WhatsApp", true)
	raw, err := json.Marshal(publicView(f.order(t, o.ID), f.now, nil))
	if err != nil {
		t.Fatal(err)
	}
	for _, leak := range []string{"trackingFailure", "trackingNotified", string(orders.TrackingNoWhatsApp)} {
		if strings.Contains(string(raw), leak) {
			t.Errorf("a página do cliente recebe %q: %s", leak, raw)
		}
	}
}

func TestLote227ReasonComesFromTheFixedList(t *testing.T) {
	for text, want := range map[string]orders.TrackingFailureReason{
		"número sem WhatsApp":                                    orders.TrackingNoWhatsApp,
		"O numero NÃO  TEM whatsapp.":                            orders.TrackingNoWhatsApp,
		"O número de telefone compartilhado por url é inválido.": orders.TrackingInvalidNumber,
		"Número inválido":                                        orders.TrackingInvalidNumber,
		"código inválido":                                        orders.TrackingOtherReason,
		"WhatsApp não carregou":                                  orders.TrackingOtherReason,
		"":                                                       orders.TrackingOtherReason,
		clientText:                                               orders.TrackingOtherReason,
	} {
		if got := trackingFailureReason(text); got != want {
			t.Errorf("%q = %s; quero %s", text, got, want)
		}
	}
}
