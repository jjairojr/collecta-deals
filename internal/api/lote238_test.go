package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"opdeals/internal/orders"
)

// Lote 238 (G751): a loja avisa o rastreio por fora e tira a marca do painel, sem mexer no
// aviso automático nem na fila.

func (f *postSaleFixture) told(t *testing.T, id, code string) *httptest.ResponseRecorder {
	t.Helper()
	return f.do(t, http.MethodPost, "/api/orders/"+id+"/tracking-told", map[string]string{"code": code}, admin())
}

func (f *postSaleFixture) undoTold(t *testing.T, id, code string) *httptest.ResponseRecorder {
	t.Helper()
	return f.do(t, http.MethodPost, "/api/orders/"+id+"/undo-tracking-told", map[string]string{"code": code}, admin())
}

// panelTold é o aviso à mão como o painel o recebe na lista.
func (f *postSaleFixture) panelTold(t *testing.T, id string) *orders.TrackingTold {
	t.Helper()
	for _, o := range decodeBody[[]orders.Order](t, f.do(t, http.MethodGet, "/api/orders", nil, admin())) {
		if o.ID == id {
			return o.TrackingToldByHand
		}
	}
	t.Fatalf("pedido %s fora da lista", id)
	return nil
}

func wantOK(t *testing.T, rec *httptest.ResponseRecorder) orders.Order {
	t.Helper()
	if rec.Code != http.StatusOK {
		t.Fatalf("resposta %d: %s", rec.Code, rec.Body)
	}
	return decodeBody[orders.Order](t, rec)
}

// automatic é tudo o que o aviso automático grava no pedido.
func automatic(o orders.Order) []any {
	return []any{o.TrackingNotified, o.TrackingNotifiedAt, o.TrackingFailure, o.Status, o.TrackingCode, o.Notes}
}

func TestLote238ToldByHandHidesTheMarkAndUndoBringsItBack(t *testing.T) {
	posted := trackingUntoldSince.Add(34 * time.Hour)
	recorded := func(o *orders.Order) {
		o.TrackingNotified = "BR1"
		o.TrackingFailure = &orders.TrackingFailure{Code: "BR1", At: posted, Reason: orders.TrackingNoWhatsApp}
	}
	for name, c := range map[string]struct {
		age  time.Duration
		edit func(*orders.Order)
		want orders.TrackingFailureReason
	}{
		"falha gravada":       {time.Hour, recorded, orders.TrackingNoWhatsApp},
		"telefone incompleto": {time.Hour, func(o *orders.Order) { o.Buyer.Phone = shortPhone }, orders.TrackingShortPhone},
		"passou do prazo":     {trackingFreshness + time.Hour, nil, orders.TrackingTooLate},
	} {
		t.Run(name, func(t *testing.T) {
			f := openBotServer(t)
			o := f.postedOrder(t, posted, c.age, c.edit)
			before := f.order(t, o.ID)
			due := len(trackingDue([]orders.Order{before}, f.now))
			tapped := f.now

			got := wantOK(t, f.told(t, o.ID, "BR1"))
			if got.TrackingFailure != nil || got.TrackingToldByHand == nil || !got.TrackingToldByHand.At.Equal(tapped) {
				t.Errorf("resposta = %+v %+v", got.TrackingFailure, got.TrackingToldByHand)
			}
			if p := f.panelFailure(t, o.ID); p != nil {
				t.Errorf("a marca ficou: %+v", p)
			}
			after := f.order(t, o.ID)
			if !reflect.DeepEqual(automatic(after), automatic(before)) {
				t.Errorf("o registro automático mudou: %+v; era %+v", automatic(after), automatic(before))
			}
			if len(trackingDue([]orders.Order{after}, f.now)) != due || len(f.claim(t).Items) != due {
				t.Error("a fila mudou")
			}

			// Tocar de novo, mais tarde, não muda a hora.
			f.now = f.now.Add(2 * time.Hour)
			wantOK(t, f.told(t, o.ID, "br 1"))
			if p := f.panelTold(t, o.ID); p == nil || !p.At.Equal(tapped) || p.Code != "BR1" {
				t.Errorf("segundo toque = %+v", p)
			}

			got = wantOK(t, f.undoTold(t, o.ID, "BR1"))
			if got.TrackingToldByHand != nil || got.TrackingFailure == nil || got.TrackingFailure.Reason != c.want {
				t.Errorf("desfeito = %+v %+v", got.TrackingToldByHand, got.TrackingFailure)
			}
			if !reflect.DeepEqual(automatic(f.order(t, o.ID)), automatic(before)) {
				t.Error("desfazer mudou o registro automático")
			}
			wantOK(t, f.undoTold(t, o.ID, "BR1"))
		})
	}
}

// Código trocado: o cliente tem o velho, e a marca volta quando o novo também não sai.
func TestLote238NewCodeBringsTheMarkBack(t *testing.T) {
	f := openBotServer(t)
	o := f.postedOrder(t, trackingUntoldSince.Add(34*time.Hour), trackingFreshness+time.Hour, nil)
	wantOK(t, f.told(t, o.ID, "BR1"))

	f.setTracking(t, o.ID, "BR2")
	f.wantReason(t, o.ID, orders.TrackingTooLate)
	if p := f.panelTold(t, o.ID); p != nil {
		t.Errorf("o painel diz que o código novo foi avisado: %+v", p)
	}

	// A tela ainda aberta no código velho não marca nem desfaz o novo.
	for _, rec := range []*httptest.ResponseRecorder{f.told(t, o.ID, "BR1"), f.undoTold(t, o.ID, "BR1")} {
		if rec.Code != http.StatusConflict || strings.TrimSpace(rec.Body.String()) != toldCodeChanged {
			t.Errorf("código velho: %d %s", rec.Code, rec.Body)
		}
	}

	f.now = f.now.Add(time.Hour)
	if got := wantOK(t, f.told(t, o.ID, "BR2")).TrackingToldByHand; got == nil || got.Code != "BR2" || !got.At.Equal(f.now) {
		t.Errorf("código novo avisado = %+v", got)
	}
}

// Os três casos do código trocado depois de avisar à mão: o aviso à mão deixa de valer na
// hora, e a marca só volta já quando o sistema não vai mandar o código novo.
func TestLote238NewCodeFollowsTheQueue(t *testing.T) {
	failed := func(o *orders.Order) {
		o.TrackingNotified = "BR1"
		o.TrackingFailure = &orders.TrackingFailure{Code: "BR1", At: trackingUntoldSince, Reason: orders.TrackingNoWhatsApp}
	}
	for name, c := range map[string]struct {
		age  time.Duration
		edit func(*orders.Order)
		want orders.TrackingFailureReason
		due  int
	}{
		"até 3 dias, telefone bom":        {time.Hour, failed, "", 1},
		"até 3 dias, telefone incompleto": {time.Hour, func(o *orders.Order) { o.Buyer.Phone = shortPhone }, orders.TrackingShortPhone, 0},
		"mais de 3 dias":                  {trackingFreshness + time.Hour, failed, orders.TrackingTooLate, 0},
	} {
		t.Run(name, func(t *testing.T) {
			f := openBotServer(t)
			o := f.postedOrder(t, trackingUntoldSince.Add(34*time.Hour), c.age, c.edit)
			wantOK(t, f.told(t, o.ID, "BR1"))
			f.setTracking(t, o.ID, "BR2")
			if p := f.panelTold(t, o.ID); p != nil {
				t.Errorf("o aviso à mão do código velho ficou: %+v", p)
			}
			f.wantReason(t, o.ID, c.want)
			f.now = f.now.Add(trackingRetry)
			if due := trackingDue([]orders.Order{f.order(t, o.ID)}, f.now); len(due) != c.due {
				t.Errorf("a fila tem %d avisos, quero %d", len(due), c.due)
			}
		})
	}
}

// Código trocado ainda no prazo: o aviso automático do novo sai como antes.
func TestLote238NewCodeInTimeGoesOutByItself(t *testing.T) {
	f := openBotServer(t)
	o := f.postedOrder(t, trackingUntoldSince.Add(34*time.Hour), time.Hour, nil)
	f.trackingFailed(t, f.trackingItem(t), "WhatsApp não carregou", true)
	wantOK(t, f.told(t, o.ID, "BR1"))

	f.setTracking(t, o.ID, "BR2")
	f.now = f.now.Add(trackingRetry)
	f.trackingDelivered(t, f.trackingItem(t))
	if got := f.order(t, o.ID); got.TrackingNotified != "BR2" || got.TrackingFailure != nil {
		t.Errorf("aviso do código novo = %q %+v", got.TrackingNotified, got.TrackingFailure)
	}
	f.wantReason(t, o.ID, "")
}

func TestLote238OnlyWithAMarkAndInShipped(t *testing.T) {
	posted := trackingUntoldSince.Add(34 * time.Hour)
	late := trackingFreshness + time.Hour
	for name, c := range map[string]struct {
		age  time.Duration
		edit func(*orders.Order)
	}{
		"no prazo, o sistema ainda avisa": {time.Hour, nil},
		"já avisado pelo sistema":         {late, func(o *orders.Order) { o.TrackingNotified = "BR1" }},
		"entregue":                        {late, func(o *orders.Order) { o.Status = orders.StatusDelivered }},
		"entregue com falha gravada": {late, func(o *orders.Order) {
			o.Status = orders.StatusDelivered
			o.TrackingFailure = &orders.TrackingFailure{Code: "BR1", At: posted, Reason: orders.TrackingOtherReason}
		}},
		"reembolsado": {late, func(o *orders.Order) { o.Status = orders.StatusRefunded }},
		"sem código":  {late, func(o *orders.Order) { o.TrackingCode = "" }},
	} {
		t.Run(name, func(t *testing.T) {
			f := openBotServer(t)
			o := f.postedOrder(t, posted, c.age, c.edit)
			before := f.order(t, o.ID)
			rec := f.told(t, o.ID, o.TrackingCode)
			if rec.Code != http.StatusConflict {
				t.Errorf("resposta %d: %s", rec.Code, rec.Body)
			}
			if left := strings.TrimSpace(rec.Body.String()) == toldLeftShipped; left != (o.Status != orders.StatusShipped) {
				t.Errorf("o motivo não combina com a situação %s: %s", o.Status, rec.Body)
			}
			// Sem código no pedido, não há o que avisar: a recusa diz que o código mudou.
			if o.TrackingCode == "" && strings.TrimSpace(rec.Body.String()) != toldCodeChanged {
				t.Errorf("sem código, a recusa foi: %s", rec.Body)
			}
			if !reflect.DeepEqual(f.order(t, o.ID), before) {
				t.Error("a recusa gravou no pedido")
			}
		})
	}
}

func TestLote238NeedsTheAdminToken(t *testing.T) {
	f := openBotServer(t)
	o := f.postedOrder(t, trackingUntoldSince.Add(34*time.Hour), trackingFreshness+time.Hour, nil)
	for _, path := range []string{"/tracking-told", "/undo-tracking-told"} {
		if rec := f.do(t, http.MethodPost, "/api/orders/"+o.ID+path, map[string]string{"code": "BR1"}, nil); rec.Code != http.StatusUnauthorized {
			t.Errorf("%s sem token = %d", path, rec.Code)
		}
	}
	if f.order(t, o.ID).TrackingToldByHand != nil {
		t.Error("gravou sem token")
	}
}

func TestLote238CustomerNeverSeesIt(t *testing.T) {
	f := openBotServer(t)
	o := f.postedOrder(t, trackingUntoldSince.Add(34*time.Hour), trackingFreshness+time.Hour, nil)
	wantOK(t, f.told(t, o.ID, "BR1"))
	raw, err := json.Marshal(publicView(f.order(t, o.ID), f.now, nil))
	if err != nil {
		t.Fatal(err)
	}
	page := f.do(t, http.MethodGet, "/api/orders/"+o.ID, nil, nil)
	if page.Code != http.StatusOK {
		t.Fatalf("página do pedido = %d", page.Code)
	}
	for _, body := range []string{string(raw), page.Body.String()} {
		if strings.Contains(strings.ToLower(body), "told") {
			t.Errorf("a página do cliente recebe o aviso à mão: %s", body)
		}
	}
}
