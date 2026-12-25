package api

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/promos"
)

// Varredura de 23/12: ramos do cartão no site (cardpay.go) e da troca do rascunho do
// checkout (checkout_draft.go) que nenhum teste prendia. Só testes, só dado fictício.

// Pedido fechado nem consulta o Mercado Pago antes de dizer que encerrou.
func TestCardClosedOrderSkipsLookup(t *testing.T) {
	d := newCardDesk(t)
	var lookups atomic.Int32
	d.gw.search = func(context.Context, string) ([]mercadopago.PaymentResult, error) {
		lookups.Add(1)
		return nil, nil
	}
	if _, err := d.f.s.Checkout.Orders.Update(d.id, func(o *orders.Order) { o.Status = orders.StatusCancelled }); err != nil {
		t.Fatal(err)
	}
	d.want(t, "cancelado", d.touch(t), http.StatusConflict, "pedido_encerrado", 0)
	if n := lookups.Load(); n != 0 {
		t.Fatalf("consultou o Mercado Pago %d vez(es) com o pedido fechado", n)
	}
}

// A busca acha o pagamento aprovado, mas o pedido não grava: o site ouve "aprovado" e
// não cobra de novo.
func TestCardApprovedFoundButOrderWriteFailsSaysApproved(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("como root a pasta só de leitura ainda grava")
	}
	d := newCardDesk(t)
	// O pedido vai para uma pasta própria, que o teste deixa só de leitura.
	dir := filepath.Join(t.TempDir(), "pedidos")
	if err := os.Mkdir(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	o := d.order(t)
	d.f.s.Checkout.Orders = orders.NewStore(filepath.Join(dir, "orders.json"), d.f.s.Checkout.Log)
	o = d.f.seed(t, o)
	d.id = o.ID
	pay := mercadopago.Payment{ID: 4242, Status: "approved", StatusDetail: "accredited", ExternalReference: o.ID, AmountBRL: o.Totals.TotalBRL, CreatedAt: time.Now()}
	d.put(pay)
	d.gw.search = func(context.Context, string) ([]mercadopago.PaymentResult, error) {
		return []mercadopago.PaymentResult{{ID: pay.ID, Status: pay.Status}}, nil
	}
	if err := os.Chmod(dir, 0o500); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Chmod(dir, 0o755) })
	d.want(t, "aprovado sem gravar", d.touch(t), http.StatusOK, approved, 0)
}

// O cupom da loja que esgotou depois da recusa diz que não cobrou.
func TestCardPromoUsedUpSaysNotCharged(t *testing.T) {
	d := &cardDesk{}
	f, gw := cardServer(t, true, "APP_USR-pub")
	d.f, d.gw = f, gw
	f.addPromo(t, promos.Promo{Code: "UMA", Kind: promos.KindPercent, PercentBps: 1000, Active: true, MaxUses: 1})
	body := cardOrderBody()
	body["lines"] = []map[string]interface{}{{"sku": teachSKU, "qty": 1, "unitCents": 25000, "cardCents": 27500}}
	body["collectaUserId"], body["promoCode"] = "u1", "UMA"
	d.id = createCardOrder(t, f, body).ID
	d.refuse(t)
	other := otherBuyer(cardOrderBody())
	other["lines"] = body["lines"]
	other["collectaUserId"], other["promoCode"] = "u2", "UMA"
	d.deskFor(t, other)
	rec := d.touch(t)
	d.want(t, "cupom da loja", rec, http.StatusConflict, "cupom_esgotado", 1)
	if !strings.Contains(rec.Body.String(), notCharged) {
		t.Fatalf("não diz que não cobrou: %s", rec.Body.String())
	}
}

// Sem parcelas no pedido de pagamento, vai 1 parcela ao Mercado Pago.
func TestCardMissingInstallmentsSendsOne(t *testing.T) {
	f, gw := cardServer(t, true, "APP_USR-pub")
	out := createCardOrder(t, f, cardOrderBody())
	body := payBody(0)
	delete(body, "installments")
	if rec := f.do(t, http.MethodPost, "/api/orders/"+out.ID+"/card", body, storefrontHeaders()); rec.Code != http.StatusOK {
		t.Fatalf("card: %d %s", rec.Code, rec.Body.String())
	}
	if len(gw.inputs) != 1 || gw.inputs[0].Installments != 1 {
		t.Fatalf("parcelas enviadas = %+v", gw.inputs)
	}
}

// A troca do rascunho devolve dados de quem compra: nada de guardar em cache.
func TestDraftRedeemIsNoStore(t *testing.T) {
	f := checkoutServer(t)
	_, code := f.saveDraft(t, "203.0.113.7", sampleDraft())
	rec := f.redeemDraft(t, "198.51.100.9", code)
	if rec.Code != http.StatusOK || rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("troca: %d, Cache-Control %q", rec.Code, rec.Header().Get("Cache-Control"))
	}
}

// Corpo grande na troca é recusado sem gastar o código.
func TestDraftRedeemHugeBodyKeepsCode(t *testing.T) {
	f := checkoutServer(t)
	_, code := f.saveDraft(t, "203.0.113.7", sampleDraft())
	big := map[string]any{"code": code, "sobra": strings.Repeat("x", 2<<10)}
	rec := f.do(t, http.MethodPost, "/api/checkout-draft/redeem", big, draftHeaders("198.51.100.9"))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("corpo grande: %d %s", rec.Code, rec.Body)
	}
	if rec := f.redeemDraft(t, "198.51.100.9", code); rec.Code != http.StatusOK {
		t.Fatalf("o código se perdeu no corpo grande: %d", rec.Code)
	}
}

// Venceu entre a limpeza e a troca: a troca confere o prazo sozinha.
func TestDraftRedeemChecksExpiryItself(t *testing.T) {
	now := time.Date(2026, 12, 12, 21, 0, 0, 0, time.UTC)
	d := &draftStore{now: func() time.Time { return now }}
	code, err := d.save([]byte(`{"v":1}`))
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add(draftTTL)
	if _, ok := d.redeem(code); ok {
		t.Fatal("trocou um rascunho vencido")
	}
}

// Com 10 mil IPs na janela, IP novo espera e o IP que já está segue contando.
func TestDraftIPTableCap(t *testing.T) {
	now := time.Date(2026, 12, 12, 21, 0, 0, 0, time.UTC)
	m := map[string]draftCount{}
	for i := 0; i < draftMaxIPs; i++ {
		if !take(m, fmt.Sprintf("ip-%d", i), now, 1) {
			t.Fatalf("recusou o IP %d antes do limite", i)
		}
	}
	if take(m, "ip-novo", now, 1) {
		t.Fatal("aceitou IP novo com a tabela cheia")
	}
	m["ip-0"] = draftCount{start: now.Add(-draftWindow), n: 1}
	if !take(m, "ip-0", now, 1) {
		t.Fatal("recusou IP que já estava, com a janela dele vencida")
	}
	if len(m) != draftMaxIPs {
		t.Fatalf("tabela com %d IPs", len(m))
	}
}

// A janela do IP vira exatamente aos 10 minutos.
func TestDraftWindowTurnsAtTenMinutes(t *testing.T) {
	start := time.Date(2026, 12, 12, 21, 0, 0, 0, time.UTC)
	m := map[string]draftCount{}
	for i := 0; i < draftSavesPerIP; i++ {
		take(m, "203.0.113.7", start, draftSavesPerIP)
	}
	if take(m, "203.0.113.7", start.Add(draftWindow-time.Second), draftSavesPerIP) {
		t.Fatal("passou do limite dentro da janela")
	}
	if !take(m, "203.0.113.7", start.Add(draftWindow), draftSavesPerIP) {
		t.Fatal("a janela não virou aos 10 minutos")
	}
}

// Trocar não gasta o limite de gravar, e vice-versa.
func TestDraftSaveAndRedeemCountApart(t *testing.T) {
	d := &draftStore{}
	for i := 0; i < draftRedeemsPerIP; i++ {
		if !d.allow("203.0.113.7", true) {
			t.Fatalf("troca %d recusada", i+1)
		}
	}
	if !d.allow("203.0.113.7", false) {
		t.Fatal("as trocas gastaram o limite de gravar")
	}
}
