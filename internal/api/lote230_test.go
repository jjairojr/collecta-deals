package api

import (
	"encoding/json"
	"net/http"
	"reflect"
	"strings"
	"testing"
	"time"

	"opdeals/internal/orders"
	"opdeals/internal/shipping"
)

// Lote 230 (G722): o rastreio que nunca vai sair também aparece no painel, e nada muda na
// fila de envio.

const shortPhone = "999998888"

// postedOrder é um pedido enviado em posted, já com o relógio do servidor em posted+age.
func (f *postSaleFixture) postedOrder(t *testing.T, posted time.Time, age time.Duration, edit func(*orders.Order)) orders.Order {
	t.Helper()
	f.now = posted.Add(age)
	o := f.shippedOrder(t, "BR1")
	o, err := f.s.Checkout.Orders.Update(o.ID, func(o *orders.Order) {
		o.ShippedAt = posted
		if edit != nil {
			edit(o)
		}
	})
	if err != nil {
		t.Fatal(err)
	}
	return o
}

func (f *postSaleFixture) wantReason(t *testing.T, id string, want orders.TrackingFailureReason) {
	t.Helper()
	p := f.panelFailure(t, id)
	switch {
	case want == "" && p != nil:
		t.Errorf("painel = %+v; quero nada", p)
	case want != "" && (p == nil || p.Reason != want || !p.At.IsZero()):
		t.Errorf("painel = %+v; quero %s sem hora", p, want)
	}
}

func TestLote230PanelShowsTrackingThatNeverLeft(t *testing.T) {
	posted := trackingUntoldSince.Add(34 * time.Hour)
	const hour, late = time.Hour, trackingFreshness + time.Minute
	phone := func(o *orders.Order) { o.Buyer.Phone = shortPhone }
	for name, c := range map[string]struct {
		posted time.Time
		age    time.Duration
		edit   func(*orders.Order)
		want   orders.TrackingFailureReason
	}{
		"no prazo":                         {posted, hour, nil, ""},
		"72 h em ponto, ainda na fila":     {posted, trackingFreshness, nil, ""},
		"passou de 72 h":                   {posted, late, nil, orders.TrackingTooLate},
		"telefone curto, na hora":          {posted, 0, phone, orders.TrackingShortPhone},
		"telefone curto depois de 72 h":    {posted, late, phone, orders.TrackingShortPhone},
		"sem telefone":                     {posted, hour, func(o *orders.Order) { o.Buyer.Phone = "" }, orders.TrackingShortPhone},
		"telefone com 55":                  {posted, hour, func(o *orders.Order) { o.Buyer.Phone = "+55 (62) 3333-4444" }, ""},
		"avisado":                          {posted, late, func(o *orders.Order) { o.TrackingNotified = "br 1" }, ""},
		"código trocado depois do prazo":   {posted, late, func(o *orders.Order) { o.TrackingNotified = "BR0" }, orders.TrackingTooLate},
		"código trocado no prazo":          {posted, hour, func(o *orders.Order) { o.TrackingNotified = "BR0" }, ""},
		"saiu da fila agora, no fim":       {posted, late, func(o *orders.Order) { o.TrackingNotifiedAt = posted.Add(trackingFreshness) }, ""},
		"tentado há 30 min ou mais":        {posted, late, func(o *orders.Order) { o.TrackingNotifiedAt = posted.Add(late - trackingRetry) }, orders.TrackingTooLate},
		"sem código":                       {posted, late, func(o *orders.Order) { o.TrackingCode = "" }, ""},
		"sem código, avisado o antigo":     {posted, late, func(o *orders.Order) { o.TrackingCode, o.TrackingNotified = "", "BR0" }, ""},
		"retirada":                         {posted, late, func(o *orders.Order) { o.Shipping.ServiceID = shipping.PickupServiceID }, ""},
		"junto com outro":                  {posted, late, func(o *orders.Order) { o.Shipping.ServiceID = shipping.JoinServiceID }, ""},
		"cancelado":                        {posted, late, func(o *orders.Order) { o.Status = orders.StatusCancelled }, ""},
		"entregue":                         {posted, late, func(o *orders.Order) { o.Status = orders.StatusDelivered }, ""},
		"reembolsado":                      {posted, late, func(o *orders.Order) { o.Status = orders.StatusRefunded }, ""},
		"postado um segundo antes da data": {trackingUntoldSince.Add(-time.Second), late, nil, ""},
		"curto, postado antes da data":     {trackingUntoldSince.Add(-time.Second), late, phone, ""},
		"postado na virada da data":        {trackingUntoldSince, late, nil, orders.TrackingTooLate},
		"antigo, sem data de envio":        {time.Time{}, late, func(o *orders.Order) { o.ShippedAt = time.Time{} }, ""},
		"curto e falha gravada de outro cód": {posted, hour, func(o *orders.Order) {
			o.Buyer.Phone, o.TrackingNotified = shortPhone, "BR0"
			o.TrackingFailure = &orders.TrackingFailure{Code: "BR0", At: posted, Reason: orders.TrackingNoWhatsApp}
		}, orders.TrackingShortPhone},
	} {
		t.Run(name, func(t *testing.T) {
			f := openBotServer(t)
			o := f.postedOrder(t, c.posted, c.age, c.edit)
			before := f.order(t, o.ID)
			f.wantReason(t, o.ID, c.want)

			// Mostrar no painel não grava nada, e o que o painel marca a fila não manda.
			if !reflect.DeepEqual(f.order(t, o.ID), before) {
				t.Error("mostrar no painel mudou o pedido gravado")
			}
			due := trackingDue([]orders.Order{o}, f.now)
			if c.want != "" && len(due) != 0 {
				t.Errorf("marcado no painel e na fila ao mesmo tempo")
			}
		})
	}
}

// A falha gravada diz o motivo certo: ganha do telefone curto e do prazo.
func TestLote230RecordedFailureComesFirst(t *testing.T) {
	posted := trackingUntoldSince.Add(34 * time.Hour)
	f := openBotServer(t)
	o := f.postedOrder(t, posted, time.Hour, nil)
	f.trackingFailed(t, f.trackingItem(t), "número sem WhatsApp", true)
	f.now = posted.Add(trackingFreshness + time.Hour)
	if _, err := f.s.Checkout.Orders.Update(o.ID, func(o *orders.Order) { o.Buyer.Phone = shortPhone }); err != nil {
		t.Fatal(err)
	}
	if p := f.panelFailure(t, o.ID); p == nil || p.Reason != orders.TrackingNoWhatsApp || p.At.IsZero() {
		t.Errorf("painel = %+v", p)
	}
	// Trocado o código com o prazo vencido, a falha do antigo sai e fica a conta de agora.
	f.setTracking(t, o.ID, "BR2")
	f.wantReason(t, o.ID, orders.TrackingShortPhone)
}

// Falha passageira até vencer o prazo: marca no painel, sem voltar à fila. Se a entrega for
// confirmada atrasada, a marca sai.
func TestLote230TemporaryFailureUntilTheDeadline(t *testing.T) {
	posted := trackingUntoldSince.Add(34 * time.Hour)
	f := openBotServer(t)
	o := f.postedOrder(t, posted, trackingFreshness-time.Minute, nil)
	item := f.trackingItem(t)
	f.trackingFailed(t, item, "WhatsApp não carregou", false)
	f.wantReason(t, o.ID, "")

	f.now = f.now.Add(trackingRetry)
	if items := f.claim(t).Items; len(items) != 0 {
		t.Errorf("fora do prazo e na fila: %+v", items)
	}
	f.wantReason(t, o.ID, orders.TrackingTooLate)

	// O painel recebe a mesma marca na resposta de quem salva o pedido.
	rec := f.do(t, http.MethodPatch, "/api/orders/"+o.ID, map[string]string{"notes": "x"}, admin())
	if got := decodeBody[orders.Order](t, rec).TrackingFailure; got == nil || got.Reason != orders.TrackingTooLate {
		t.Errorf("resposta = %+v", got)
	}
	if got := f.order(t, o.ID); got.TrackingFailure != nil || got.TrackingNotified != "" || got.Status != orders.StatusShipped {
		t.Errorf("gravado = %+v %q %s", got.TrackingFailure, got.TrackingNotified, got.Status)
	}

	f.trackingDelivered(t, item)
	f.wantReason(t, o.ID, "")
}

// A fila de envio é a de antes do lote: quem entra, quem fica de fora e até quando.
func TestLote230QueueIsTheSame(t *testing.T) {
	now := trackingUntoldSince.Add(200 * time.Hour)
	base := func(id string, edit func(*orders.Order)) orders.Order {
		o := orders.Order{ID: id, Status: orders.StatusShipped, TrackingCode: "BR1", ShippedAt: now.Add(-time.Hour)}
		o.Buyer.Phone = "11999998888"
		if edit != nil {
			edit(&o)
		}
		return o
	}
	all := []orders.Order{
		base("enviado", nil),
		base("entregue", func(o *orders.Order) { o.Status = orders.StatusDelivered }),
		base("72h", func(o *orders.Order) { o.ShippedAt = now.Add(-72 * time.Hour) }),
		base("72h-e-um", func(o *orders.Order) { o.ShippedAt = now.Add(-72*time.Hour - time.Second) }),
		base("curto", func(o *orders.Order) { o.Buyer.Phone = shortPhone }),
		base("retirada-com-codigo", func(o *orders.Order) { o.Shipping.ServiceID = shipping.PickupServiceID }),
		base("junto", func(o *orders.Order) { o.Shipping.ServiceID = shipping.JoinServiceID }),
		base("sem-codigo", func(o *orders.Order) { o.TrackingCode = "" }),
		base("avisado", func(o *orders.Order) { o.TrackingNotified = "BR1" }),
		base("tentado-agora", func(o *orders.Order) { o.TrackingNotifiedAt = now.Add(-29 * time.Minute) }),
		base("tentado-antes", func(o *orders.Order) { o.TrackingNotifiedAt = now.Add(-30 * time.Minute) }),
		base("pago", func(o *orders.Order) { o.Status = orders.StatusPaid }),
	}
	var got []string
	for _, o := range trackingDue(all, now) {
		got = append(got, o.ID)
	}
	if want := []string{"enviado", "entregue", "72h", "retirada-com-codigo", "tentado-antes"}; !reflect.DeepEqual(got, want) {
		t.Errorf("fila = %v; quero %v", got, want)
	}
}

func TestLote230CustomerNeverSeesTheReason(t *testing.T) {
	f := openBotServer(t)
	o := f.postedOrder(t, trackingUntoldSince.Add(time.Hour), 80*time.Hour, func(o *orders.Order) { o.Buyer.Phone = shortPhone })
	f.wantReason(t, o.ID, orders.TrackingShortPhone)
	raw, err := json.Marshal(publicView(f.order(t, o.ID), f.now, nil))
	if err != nil {
		t.Fatal(err)
	}
	for _, leak := range []string{"trackingFailure", string(orders.TrackingShortPhone), string(orders.TrackingTooLate)} {
		if strings.Contains(string(raw), leak) {
			t.Errorf("a página do cliente recebe %q", leak)
		}
	}
}
