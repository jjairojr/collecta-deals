package api

// Lote 172, G497: o pedido aberto trocado por um pedido novo do mesmo comprador guarda
// o número do novo (supersededBy). A página do pedido e Minha conta mandam só esse
// número, e só no pedido cancelado.

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"testing"

	"opdeals/internal/orders"
)

func TestNovaTentativaGuardaONumeroDoPedidoNovo(t *testing.T) {
	f := checkoutServer(t)
	body := validOrderBody(2, 25000)
	body["collectaUserId"] = "u172"
	rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("pedido A: %d %s", rec.Code, rec.Body)
	}
	var a struct {
		ID     string `json:"id"`
		Number int    `json:"number"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &a); err != nil {
		t.Fatal(err)
	}

	// Pedido só, sem troca: nem a página nem o arquivo têm o campo.
	if page := f.do(t, http.MethodGet, "/api/orders/"+a.ID, nil, storefrontHeaders()).Body.String(); strings.Contains(page, "supersededBy") {
		t.Fatalf("pedido aberto mostra supersededBy: %s", page)
	}

	body = validOrderBody(1, 25000)
	body["collectaUserId"] = "u172"
	rec = f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("pedido N: %d %s", rec.Code, rec.Body)
	}
	var n struct {
		ID     string `json:"id"`
		Number int    `json:"number"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &n); err != nil {
		t.Fatal(err)
	}
	if n.Number != a.Number+1 {
		t.Fatalf("pedido N = #%d, A = #%d", n.Number, a.Number)
	}

	got, _ := f.s.Checkout.Orders.Get(a.ID)
	wantNote := "substituído por uma nova tentativa do mesmo comprador, o pedido #" + strconv.Itoa(n.Number)
	if got.Status != orders.StatusCancelled || got.SupersededBy != n.Number || got.Notes != wantNote || got.ReplacedBy != 0 {
		t.Fatalf("pedido A = %s, trocado pelo #%d, nota %q", got.Status, got.SupersededBy, got.Notes)
	}
	newer, _ := f.s.Checkout.Orders.Get(n.ID)
	if newer.SupersededBy != 0 || newer.Status != orders.StatusPending {
		t.Fatalf("pedido N = %s, trocado pelo #%d", newer.Status, newer.SupersededBy)
	}

	// Página do pedido A: o número do N, e nada mais dele.
	var page map[string]any
	rec = f.do(t, http.MethodGet, "/api/orders/"+a.ID, nil, storefrontHeaders())
	if err := json.Unmarshal(rec.Body.Bytes(), &page); err != nil {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	if page["status"] != "cancelled" || page["supersededBy"] != float64(n.Number) {
		t.Fatalf("página do A: status %v, supersededBy %v", page["status"], page["supersededBy"])
	}
	if strings.Contains(rec.Body.String(), n.ID) {
		t.Fatalf("página do A tem o id do N: %s", rec.Body)
	}
	if strings.Contains(f.do(t, http.MethodGet, "/api/orders/"+n.ID, nil, storefrontHeaders()).Body.String(), "supersededBy") {
		t.Fatal("página do N mostra supersededBy")
	}

	// Minha conta: o A traz o número do N; o N, não.
	rec = f.do(t, http.MethodGet, "/api/orders?collectaUserId=u172", nil, storefrontHeaders())
	var list []publicOrder
	if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	if len(list) != 2 {
		t.Fatalf("Minha conta: %d pedidos", len(list))
	}
	for _, o := range list {
		want := 0
		if o.ID == a.ID {
			want = n.Number
		}
		if o.SupersededBy != want {
			t.Errorf("Minha conta, pedido #%d: supersededBy %d, quero %d", o.Number, o.SupersededBy, want)
		}
	}
}

// O campo só sai no pedido cancelado: se o painel reabrir o pedido ou ele for pago
// depois, a página não diz que foi trocado.
func TestSupersededBySoNoCancelado(t *testing.T) {
	o := orders.Order{Number: 4, Status: orders.StatusCancelled, SupersededBy: 5}
	if v := publicView(o, o.CreatedAt, nil); v.SupersededBy != 5 {
		t.Fatalf("cancelado: %d", v.SupersededBy)
	}
	o.Status = orders.StatusPaid
	if v := publicView(o, o.CreatedAt, nil); v.SupersededBy != 0 {
		t.Fatalf("pago: %d", v.SupersededBy)
	}
}
