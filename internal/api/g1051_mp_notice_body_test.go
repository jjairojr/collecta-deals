package api

import (
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"

	"opdeals/internal/orders"
)

// G1051: o aviso do Mercado Pago pode chegar com o tipo e o número só no corpo, sem
// nada no endereço. O pagamento não pode ser ignorado por isso. Assinatura feita com
// o segredo de teste, gateway falso e pedido inventado.

func (f *checkoutFixture) rawNotice(t *testing.T, query string, body map[string]any, signedID string) *httptest.ResponseRecorder {
	t.Helper()
	return f.do(t, http.MethodPost, "/api/orders/mp-webhook"+query, body,
		map[string]string{"x-signature": signature(signedID, "req-g1051", testWebhookSecret), "x-request-id": "req-g1051"})
}

func noticeBody(kind, id string) map[string]any {
	return map[string]any{"type": kind, "action": "payment.updated", "data": map[string]string{"id": id}}
}

func soldQty(t *testing.T, f *checkoutFixture) int {
	t.Helper()
	n := 0
	for _, tr := range f.soldTrades(t) {
		n += tr.Qty
	}
	return n
}

// approvedPixOrder cria um pedido Pix inventado e aprova o pagamento no gateway falso.
func approvedPixOrder(t *testing.T) (*checkoutFixture, string, string) {
	t.Helper()
	f, gw := pixServer(t, true)
	id := createCardOrder(t, f, pixOrderBody()).ID
	gw.move(testPixID, "approved", "accredited")
	return f, id, strconv.FormatInt(testPixID, 10)
}

func TestG1051NoticeOnlyInTheBodyPays(t *testing.T) {
	f, id, pay := approvedPixOrder(t)
	if rec := f.rawNotice(t, "", noticeBody("payment", pay), pay); rec.Code != http.StatusOK {
		t.Fatalf("aviso só no corpo: %d %s", rec.Code, rec.Body)
	}
	if o := f.order(t, id); o.Status != orders.StatusPaid || o.PaidAt.IsZero() || soldQty(t, f) != 2 {
		t.Fatalf("aviso só no corpo foi ignorado: pedido %s, vendidos %d", o.Status, soldQty(t, f))
	}
}

func TestG1051NoticeTypeInTheBodyIDInTheQuery(t *testing.T) {
	f, id, pay := approvedPixOrder(t)
	body := noticeBody("payment", "")
	if rec := f.rawNotice(t, "?data.id="+pay, body, pay); rec.Code != http.StatusOK {
		t.Fatalf("tipo no corpo, número no endereço: %d %s", rec.Code, rec.Body)
	}
	if o := f.order(t, id); o.Status != orders.StatusPaid {
		t.Fatalf("pedido = %s", o.Status)
	}
}

func TestG1051NoticeOldQueryFormatPays(t *testing.T) {
	f, id, pay := approvedPixOrder(t)
	if rec := f.rawNotice(t, "?topic=payment&id="+pay, nil, pay); rec.Code != http.StatusOK {
		t.Fatalf("formato antigo (topic e id): %d %s", rec.Code, rec.Body)
	}
	if o := f.order(t, id); o.Status != orders.StatusPaid {
		t.Fatalf("pedido = %s", o.Status)
	}
}

func TestG1051NoticeQueryWinsOverTheBody(t *testing.T) {
	f, id, pay := approvedPixOrder(t)
	// O endereço diz o pagamento certo; o corpo traz outro número. Vale o do endereço,
	// que é o que a assinatura cobre.
	if rec := f.rawNotice(t, "?type=payment&data.id="+pay, noticeBody("payment", "999999"), pay); rec.Code != http.StatusOK {
		t.Fatalf("endereço e corpo diferentes: %d %s", rec.Code, rec.Body)
	}
	if o := f.order(t, id); o.Status != orders.StatusPaid {
		t.Fatalf("pedido = %s", o.Status)
	}
}

func TestG1051NoticeOfAnotherKindChangesNothing(t *testing.T) {
	f, id, pay := approvedPixOrder(t)
	before := len(f.order(t, id).MP.Attempts)
	if rec := f.rawNotice(t, "", noticeBody("merchant_order", pay), pay); rec.Code != http.StatusOK {
		t.Fatalf("aviso de outro tipo: %d %s", rec.Code, rec.Body)
	}
	if o := f.order(t, id); o.Status != orders.StatusPending || soldQty(t, f) != 0 || len(o.MP.Attempts) != before {
		t.Fatalf("aviso que não é de pagamento mudou o pedido: %s, vendidos %d, tentativas %d -> %d", o.Status, soldQty(t, f), before, len(o.MP.Attempts))
	}
}

func TestG1051NoticeOnlyInTheBodyStillNeedsTheSignature(t *testing.T) {
	f, id, pay := approvedPixOrder(t)
	if rec := f.rawNotice(t, "", noticeBody("payment", pay), "123"); rec.Code != http.StatusUnauthorized {
		t.Fatalf("assinatura de outro número: %d", rec.Code)
	}
	if o := f.order(t, id); o.Status != orders.StatusPending || soldQty(t, f) != 0 {
		t.Fatalf("aviso sem assinatura válida mudou o pedido: %s", o.Status)
	}
}
