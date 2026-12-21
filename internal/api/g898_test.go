package api

import (
	"errors"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"opdeals/internal/collecta"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

// G898: a nova tentativa do mesmo comprador só troca a anterior depois que chega a ele,
// com a página do Mercado Pago gravada. Se falhar antes (MP fora, cupom recusado,
// gravação), a anterior fica intacta: o mesmo status, o mesmo Pix e a reserva.

// pixAttempt é o pedido Pix de 2 unidades (de 3) que o comprador já tem. A nova tentativa
// pede as 3: só cabe porque conta com as 2 da anterior.
func pixAttempt(t *testing.T) (*checkoutFixture, *cancelRecGW, orders.Order) {
	t.Helper()
	f, gw := cancelServer(t)
	old := mustCreate(t, f, pixLines(2))
	if old.MP.Pix == nil {
		t.Fatal("pedido sem Pix do site")
	}
	return f, gw, old
}

// wantIntact confere que a tentativa anterior não mudou e que o pedido novo não ficou.
func wantIntact(t *testing.T, f *checkoutFixture, gw *cancelRecGW, old orders.Order) {
	t.Helper()
	f.s.pixCancels.Wait()
	got := f.order(t, old.ID)
	if got.Status != old.Status || got.SupersededBy != 0 || got.Notes != old.Notes || !got.CouponsReleasedAt.IsZero() {
		t.Fatalf("anterior mudou: %s, trocado por %d, notas %q", got.Status, got.SupersededBy, got.Notes)
	}
	pix := old.MP.Pix.PaymentID
	if slices.Contains(gw.tried(), pix) || gw.status(pix) != "pending" {
		t.Fatalf("Pix %d da anterior: cancelamentos %v, status %s", pix, gw.tried(), gw.status(pix))
	}
	held, err := f.s.Checkout.Orders.Reserved(time.Now())
	if err != nil {
		t.Fatal(err)
	}
	key := old.Lines[0].StockKey()
	if held[key] != old.Lines[0].StockUnits() {
		t.Fatalf("reserva de %s = %d, quer %d (só a anterior)", key, held[key], old.Lines[0].StockUnits())
	}
	all, err := f.s.Checkout.Orders.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, o := range all {
		if o.ID != old.ID && o.Status != orders.StatusCancelled {
			t.Fatalf("pedido novo #%d ficou %s", o.Number, o.Status)
		}
	}
}

func TestRetryMPDownKeepsPreviousAttempt(t *testing.T) {
	f, gw, old := pixAttempt(t)
	f.gw.fail = true
	rec := f.do(t, http.MethodPost, "/api/orders", pixLines(3), storefrontHeaders())
	if rec.Code != http.StatusBadGateway {
		t.Fatalf("nova tentativa: %d %s", rec.Code, rec.Body)
	}
	wantIntact(t, f, gw, old)
}

func TestRetryTwiceMPDownKeepsPreviousAttempt(t *testing.T) {
	f, gw, old := pixAttempt(t)
	f.gw.fail = true
	for i := range 2 {
		rec := f.do(t, http.MethodPost, "/api/orders", pixLines(3), storefrontHeaders())
		if rec.Code != http.StatusBadGateway {
			t.Fatalf("tentativa %d: %d %s", i+1, rec.Code, rec.Body)
		}
		wantIntact(t, f, gw, old)
	}
	// O MP volta: a próxima tentativa troca a anterior, como antes.
	f.gw.fail = false
	fresh := mustCreate(t, f, pixLines(3))
	f.s.pixCancels.Wait()
	if got := f.order(t, old.ID); got.Status != orders.StatusCancelled || got.SupersededBy != fresh.Number {
		t.Fatalf("anterior = %s, trocado por %d, quer #%d", got.Status, got.SupersededBy, fresh.Number)
	}
}

func TestRetryCouponRejectedKeepsPreviousAttempt(t *testing.T) {
	f, gw, old := pixAttempt(t)
	fc := &fakeCoupons{reserveErr: &collecta.APIError{Status: http.StatusConflict, Message: "cupom já usado"}}
	f.s.Checkout.Coupons = fc
	body := pixLines(3)
	body["collectaUserId"] = "u1"
	body["couponIds"] = []string{"c9"}
	rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "coupon_invalid") {
		t.Fatalf("nova tentativa: %d %s", rec.Code, rec.Body)
	}
	wantIntact(t, f, gw, old)
}

func TestRetryPreferenceSaveFailsKeepsPreviousAttempt(t *testing.T) {
	f, gw, old := pixAttempt(t)
	orig := attachPreference
	t.Cleanup(func() { attachPreference = orig })
	attachPreference = func(*orders.Store, string, mercadopago.Preference) (orders.Order, error) {
		return orders.Order{}, errors.New("disco cheio")
	}
	rec := f.do(t, http.MethodPost, "/api/orders", pixLines(3), storefrontHeaders())
	if rec.Code != http.StatusInternalServerError || !strings.Contains(rec.Body.String(), errInternal) {
		t.Fatalf("nova tentativa: %d %s", rec.Code, rec.Body)
	}
	wantIntact(t, f, gw, old)
}

// Deu certo: a anterior continua trocada, mas só depois do MP e da gravação.
func TestRetrySuccessReplacesAfterPreferenceSaved(t *testing.T) {
	f, gw, old := pixAttempt(t)
	orig := attachPreference
	t.Cleanup(func() { attachPreference = orig })
	var atSave orders.Status
	attachPreference = func(st *orders.Store, id string, pref mercadopago.Preference) (orders.Order, error) {
		o, err := st.Get(old.ID)
		if err != nil {
			t.Fatal(err)
		}
		atSave = o.Status
		return orig(st, id, pref)
	}
	fresh := mustCreate(t, f, pixLines(3))
	if atSave != orders.StatusPending {
		t.Fatalf("anterior já era %q ao gravar a página do MP", atSave)
	}
	f.s.pixCancels.Wait()
	got := f.order(t, old.ID)
	if got.Status != orders.StatusCancelled || got.SupersededBy != fresh.Number || !strings.Contains(got.Notes, replacedNote) {
		t.Fatalf("anterior = %s, trocado por %d, notas %q", got.Status, got.SupersededBy, got.Notes)
	}
	if pix := old.MP.Pix.PaymentID; !slices.Contains(gw.tried(), pix) || gw.status(pix) != "cancelled" {
		t.Fatalf("Pix %d da anterior segue valendo (cancelados %v)", pix, gw.tried())
	}
	if n := f.order(t, fresh.ID); n.Status != orders.StatusPending || n.MP.Pix == nil {
		t.Fatalf("pedido novo = %s, Pix %v", n.Status, n.MP.Pix)
	}
}

// pixCount é quantos Pix do site o gateway criou.
func pixCount(gw *cancelRecGW) int {
	gw.pmu.Lock()
	defer gw.pmu.Unlock()
	return len(gw.inputs)
}

// G898 (i): o Pix da anterior é pago entre o CreateBeside e o Replace. A anterior fica paga
// e o pedido novo, que contou o estoque dela como livre, é cancelado antes do Pix do site e
// da resposta.
func TestRetryPreviousPaidMidwayCancelsNewOrder(t *testing.T) {
	f, gw, old := pixAttempt(t)
	orig := attachPreference
	t.Cleanup(func() { attachPreference = orig })
	attachPreference = func(st *orders.Store, id string, pref mercadopago.Preference) (orders.Order, error) {
		saved, err := orig(st, id, pref)
		if err != nil {
			return saved, err
		}
		pay := mercadopago.Payment{
			ID: old.MP.Pix.PaymentID, Status: "approved", StatusDetail: "accredited", ExternalReference: old.ID,
			AmountBRL: old.Totals.TotalBRL, Method: "pix", Type: "bank_transfer",
		}
		gw.set(pay)
		if err := f.s.applyPayment(t.Context(), pay); err != nil {
			t.Fatal(err)
		}
		return saved, nil
	}
	rec := f.do(t, http.MethodPost, "/api/orders", pixLines(3), storefrontHeaders())
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), `"previous_order_active"`) {
		t.Fatalf("nova tentativa: %d %s", rec.Code, rec.Body)
	}
	f.s.pixCancels.Wait()
	if got := f.order(t, old.ID); got.Status != orders.StatusPaid || got.SupersededBy != 0 {
		t.Fatalf("anterior = %s, trocado por %d", got.Status, got.SupersededBy)
	}
	if slices.Contains(gw.tried(), old.MP.Pix.PaymentID) {
		t.Fatalf("Pix pago da anterior foi cancelado: %v", gw.tried())
	}
	if n := pixCount(gw); n != 1 {
		t.Fatalf("%d Pix do site criados, quer só o da anterior", n)
	}
	all, err := f.s.Checkout.Orders.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, o := range all {
		if o.ID != old.ID && (o.Status != orders.StatusCancelled || o.MP.Pix != nil) {
			t.Fatalf("pedido novo #%d ficou %s, Pix %v", o.Number, o.Status, o.MP.Pix)
		}
	}
	held, err := f.s.Checkout.Orders.Reserved(time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if k := old.Lines[0].StockKey(); held[k] != 0 {
		t.Fatalf("reserva de %s = %d depois da venda", k, held[k])
	}
}

// G898 (ii): a troca falha uma vez depois do MP. A segunda tentativa vale.
func TestRetryReplaceFailsOnceThenReplaces(t *testing.T) {
	f, gw, old := pixAttempt(t)
	orig := replaceOrders
	t.Cleanup(func() { replaceOrders = orig })
	calls := 0
	replaceOrders = func(st *orders.Store, ids []string, match func(orders.Order) bool, note string, by int) ([]orders.Order, []orders.Order, error) {
		calls++
		if calls == 1 {
			return nil, nil, errors.New("disco cheio")
		}
		return orig(st, ids, match, note, by)
	}
	fresh := mustCreate(t, f, pixLines(3))
	f.s.pixCancels.Wait()
	if calls != 2 {
		t.Fatalf("%d tentativas de troca, quer 2", calls)
	}
	if got := f.order(t, old.ID); got.Status != orders.StatusCancelled || got.SupersededBy != fresh.Number {
		t.Fatalf("anterior = %s, trocado por %d", got.Status, got.SupersededBy)
	}
	if pix := old.MP.Pix.PaymentID; gw.status(pix) != "cancelled" {
		t.Fatalf("Pix %d da anterior segue valendo", pix)
	}
	if n := f.order(t, fresh.ID); n.Status != orders.StatusPending || n.MP.Pix == nil {
		t.Fatalf("pedido novo = %s, Pix %v", n.Status, n.MP.Pix)
	}
}

// G898 (ii): a troca falha duas vezes depois do MP. O pedido novo não ganha Pix do site,
// é cancelado e o erro vai à resposta. A anterior segue com o Pix dela: só um Pix vale.
func TestRetryReplaceFailsTwiceNoNewPix(t *testing.T) {
	f, gw, old := pixAttempt(t)
	orig := replaceOrders
	t.Cleanup(func() { replaceOrders = orig })
	calls := 0
	replaceOrders = func(*orders.Store, []string, func(orders.Order) bool, string, int) ([]orders.Order, []orders.Order, error) {
		calls++
		return nil, nil, errors.New("disco cheio")
	}
	rec := f.do(t, http.MethodPost, "/api/orders", pixLines(3), storefrontHeaders())
	if rec.Code != http.StatusInternalServerError || !strings.Contains(rec.Body.String(), errInternal) {
		t.Fatalf("nova tentativa: %d %s", rec.Code, rec.Body)
	}
	if calls != 2 {
		t.Fatalf("%d tentativas de troca, quer 2", calls)
	}
	if n := pixCount(gw); n != 1 {
		t.Fatalf("%d Pix do site criados, quer só o da anterior", n)
	}
	wantIntact(t, f, gw, old)
}
