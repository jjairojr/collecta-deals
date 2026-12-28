package api

import (
	"net/http"
	"strings"
	"testing"

	"opdeals/internal/orders"
	"opdeals/internal/promos"
)

// G1440: código promocional sem login, 1 uso por CPF e 1 por conta.

const (
	g1440CPF      = "529.982.247-25" // o mesmo de validOrderBody
	g1440OtherCPF = "111.444.777-35"
)

func addAnonovo10(t *testing.T, f *checkoutFixture) {
	t.Helper()
	p := promos.Promo{Code: "ANONOVO10", Kind: promos.KindPercent, PercentBps: 1000, ValidUntil: "2027-01-04", Active: true}
	if _, err := f.s.Checkout.Promos.Add(p); err != nil {
		t.Fatal(err)
	}
}

// guestPromoBody é um pedido de visitante (sem collectaUserId) com o código.
func guestPromoBody(code, cpf, email string) map[string]interface{} {
	b := validOrderBody(1, 25000)
	b["promoCode"] = code
	b["buyer"] = map[string]string{"name": "Ana Souza", "email": email, "phone": "(11) 99999-8888", "cpf": cpf}
	return b
}

func (f *checkoutFixture) setStatus(t *testing.T, id string, st orders.Status) {
	t.Helper()
	if _, err := f.s.Checkout.Orders.Update(id, func(o *orders.Order) { o.Status = st }); err != nil {
		t.Fatal(err)
	}
}

func (f *checkoutFixture) g1440Check(t *testing.T, body map[string]string) (int, string) {
	t.Helper()
	rec := f.do(t, http.MethodPost, "/api/promos/check", body, storefrontHeaders())
	return rec.Code, rec.Body.String()
}

func wantUsedByBuyer(t *testing.T, what string, code int, body string) {
	t.Helper()
	if code != http.StatusConflict || !strings.Contains(body, promoUsedByBuyer) || !strings.Contains(body, "Ele vale uma vez por pessoa.") {
		t.Fatalf("%s: quer 409 %q, veio %d %s", what, promoUsedByBuyer, code, body)
	}
}

func TestG1440GuestApplies(t *testing.T) {
	f := checkoutServer(t)
	addAnonovo10(t, f)
	if code, body := f.g1440Check(t, map[string]string{"code": "anonovo10"}); code != http.StatusOK {
		t.Fatalf("check visitante sem CPF: %d %s", code, body)
	}
	if code, body := f.g1440Check(t, map[string]string{"code": "ANONOVO10", "cpf": g1440CPF}); code != http.StatusOK {
		t.Fatalf("check visitante com CPF: %d %s", code, body)
	}
	o := f.createPromoOrder(t, guestPromoBody("ANONOVO10", g1440CPF, "ana@example.com"))
	if o.CollectaUserID != "" || o.Promo == nil || o.Promo.Code != "ANONOVO10" || o.Promo.PercentBps != 1000 {
		t.Fatalf("pedido visitante: conta %q promo %+v", o.CollectaUserID, o.Promo)
	}
	if o.Totals.ItemsBRL != 250 || o.Totals.DiscountBRL != 25 {
		t.Fatalf("10%% sobre os itens: %+v", o.Totals)
	}
}

func TestG1440GuestSecondUseSameCPF(t *testing.T) {
	f := checkoutServer(t)
	addAnonovo10(t, f)
	first := f.createPromoOrder(t, guestPromoBody("ANONOVO10", g1440CPF, "ana@example.com"))
	f.markPaid(t, first.ID)

	// Outro e-mail, mesmo CPF: não é troca de tentativa, é segundo uso.
	rec := f.do(t, http.MethodPost, "/api/orders", guestPromoBody("ANONOVO10", g1440CPF, "outra@example.com"), storefrontHeaders())
	wantUsedByBuyer(t, "pedido, mesmo CPF", rec.Code, rec.Body.String())
	code, body := f.g1440Check(t, map[string]string{"code": "ANONOVO10", "cpf": "52998224725"})
	wantUsedByBuyer(t, "check, mesmo CPF", code, body)
	// Sem CPF a conferência pula só o limite por CPF; o pedido confere de novo.
	if code, body := f.g1440Check(t, map[string]string{"code": "ANONOVO10"}); code != http.StatusOK {
		t.Fatalf("check sem CPF: %d %s", code, body)
	}
	// Outra pessoa segue podendo usar.
	f.createPromoOrder(t, guestPromoBody("ANONOVO10", g1440OtherCPF, "bia@example.com"))
}

func TestG1440AccountWithCPFFromGuestOrder(t *testing.T) {
	f := checkoutServer(t)
	addAnonovo10(t, f)
	first := f.createPromoOrder(t, guestPromoBody("ANONOVO10", g1440CPF, "ana@example.com"))
	f.markPaid(t, first.ID)

	body := promoBody(1, 25000, "ANONOVO10") // conta u1, mesmo CPF
	body["buyer"] = map[string]string{"name": "Ana Souza", "email": "conta@example.com", "phone": "(11) 99999-8888", "cpf": g1440CPF}
	rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
	wantUsedByBuyer(t, "conta com CPF do visitante", rec.Code, rec.Body.String())
	code, out := f.g1440Check(t, map[string]string{"code": "ANONOVO10", "collectaUserId": "u1", "cpf": g1440CPF})
	wantUsedByBuyer(t, "check conta com CPF do visitante", code, out)
}

func TestG1440OncePerAccount(t *testing.T) {
	f := checkoutServer(t)
	addAnonovo10(t, f)
	first := f.createPromoOrder(t, promoBody(1, 25000, "ANONOVO10"))
	f.markPaid(t, first.ID)

	again := promoBody(1, 25000, "ANONOVO10") // mesma conta, outro CPF e e-mail
	again["buyer"] = map[string]string{"name": "Bia Lima", "email": "bia@example.com", "phone": "(11) 99999-7777", "cpf": g1440OtherCPF}
	rec := f.do(t, http.MethodPost, "/api/orders", again, storefrontHeaders())
	wantUsedByBuyer(t, "mesma conta, outro CPF", rec.Code, rec.Body.String())
	code, out := f.g1440Check(t, map[string]string{"code": "ANONOVO10", "collectaUserId": "u1"})
	wantUsedByBuyer(t, "check mesma conta sem CPF", code, out)
}

func TestG1440ReferralCouponStillNeedsAccount(t *testing.T) {
	f, _ := couponServer(t)
	body := validOrderBody(1, 25000)
	body["couponIds"] = []string{"c1"}
	rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "cupom exige login") {
		t.Fatalf("indicação sem conta: %d %s", rec.Code, rec.Body.String())
	}
	if all, _ := f.s.Checkout.Orders.List(); len(all) != 0 {
		t.Fatalf("recusa não pode gravar pedido: %+v", all)
	}
}

func TestG1440NewGuestBemvindo(t *testing.T) {
	f := checkoutServer(t)
	// Outro visitante já comprou: conta vazia não pode valer como "mesma pessoa".
	other := guestPromoBody("BEMVINDO", g1440OtherCPF, "bia@example.com")
	f.markPaid(t, f.createPromoOrder(t, other).ID)

	if code, body := f.g1440Check(t, map[string]string{"code": "BEMVINDO", "cpf": g1440CPF}); code != http.StatusOK {
		t.Fatalf("check BEMVINDO visitante novo: %d %s", code, body)
	}
	o := f.createPromoOrder(t, guestPromoBody("BEMVINDO", g1440CPF, "ana@example.com"))
	if o.Promo == nil || o.Promo.Code != "BEMVINDO" {
		t.Fatalf("promo = %+v", o.Promo)
	}
	// Segunda compra do mesmo CPF mantém o motivo de antes (primeira compra).
	f.markPaid(t, o.ID)
	rec := f.do(t, http.MethodPost, "/api/orders", guestPromoBody("BEMVINDO", g1440CPF, "outra@example.com"), storefrontHeaders())
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), promoNotFirst) {
		t.Fatalf("BEMVINDO segunda vez: %d %s", rec.Code, rec.Body.String())
	}
}

func TestG1440CancelledOrExpiredDoesNotCount(t *testing.T) {
	for _, st := range []orders.Status{orders.StatusCancelled, orders.StatusExpired} {
		t.Run(string(st), func(t *testing.T) {
			f := checkoutServer(t)
			addAnonovo10(t, f)
			first := f.createPromoOrder(t, guestPromoBody("ANONOVO10", g1440CPF, "ana@example.com"))
			f.setStatus(t, first.ID, st)
			if code, body := f.g1440Check(t, map[string]string{"code": "ANONOVO10", "cpf": g1440CPF}); code != http.StatusOK {
				t.Fatalf("check depois de %s: %d %s", st, code, body)
			}
			f.createPromoOrder(t, guestPromoBody("ANONOVO10", g1440CPF, "outra@example.com"))
		})
	}
}

// Quem volta ao próprio Pix aberto não é recusado: o pedido novo troca a tentativa.
func TestG1440ReturnToOwnPendingPix(t *testing.T) {
	f := checkoutServer(t)
	addAnonovo10(t, f)
	first := f.createPromoOrder(t, guestPromoBody("ANONOVO10", g1440CPF, "ana@example.com"))
	if code, body := f.g1440Check(t, map[string]string{"code": "ANONOVO10", "cpf": g1440CPF}); code != http.StatusOK {
		t.Fatalf("check com o próprio Pix aberto: %d %s", code, body)
	}
	second := f.createPromoOrder(t, guestPromoBody("ANONOVO10", g1440CPF, "ana@example.com"))
	got, _ := f.s.Checkout.Orders.Get(first.ID)
	if got.Status != orders.StatusCancelled || second.Promo == nil {
		t.Fatalf("troca de tentativa: primeiro %s, segundo promo %+v", got.Status, second.Promo)
	}
}

func TestG1440CheckRejectsBadCPF(t *testing.T) {
	f := checkoutServer(t)
	addAnonovo10(t, f)
	code, body := f.g1440Check(t, map[string]string{"code": "ANONOVO10", "cpf": "111.111.111-11"})
	if code != http.StatusBadRequest || !strings.Contains(body, "cpf inválido") {
		t.Fatalf("cpf inválido: %d %s", code, body)
	}
}

// Código fora de ANONOVO10 e BEMVINDO fica com a regra de antes: vale sem conta e
// não tem o limite por CPF (CEO, G1440).
func TestG1440OtherCodeKeepsOldRule(t *testing.T) {
	f := checkoutServer(t)
	p := promos.Promo{Code: "NATAL10", Kind: promos.KindPercent, PercentBps: 1000, Active: true}
	if _, err := f.s.Checkout.Promos.Add(p); err != nil {
		t.Fatal(err)
	}
	first := f.createPromoOrder(t, guestPromoBody("NATAL10", g1440CPF, "ana@example.com"))
	f.markPaid(t, first.ID)
	if code, body := f.g1440Check(t, map[string]string{"code": "NATAL10", "cpf": g1440CPF}); code != http.StatusOK {
		t.Fatalf("check outro código, mesmo CPF: %d %s", code, body)
	}
	second := f.createPromoOrder(t, guestPromoBody("NATAL10", g1440CPF, "outra@example.com"))
	if second.Promo == nil || second.Promo.Code != "NATAL10" {
		t.Fatalf("segundo uso de outro código: promo %+v", second.Promo)
	}
}
