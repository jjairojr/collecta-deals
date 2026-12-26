package api

// Lote 242, parte 1: a página do pedido vencido, ou recusado com a reserva já solta, recebe
// o SKU de cada linha para oferecer os mesmos itens de novo. Nos outros casos o SKU não vai,
// e o site mostra a tela de antes. Um caso por linha da tabela do lote.

import (
	"encoding/json"
	"net/http"
	"reflect"
	"strings"
	"testing"
	"time"

	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
)

func TestSKUSoNoPedidoQueDaParaComprarDeNovo(t *testing.T) {
	now := time.Date(2026, 12, 15, 18, 0, 0, 0, time.UTC)
	late, open := now.Add(-time.Minute), now.Add(time.Hour)
	attempt := func(status string) []orders.PaymentAttempt {
		return []orders.PaymentAttempt{{PaymentID: 1, Status: status}}
	}
	cases := map[string]struct {
		o    orders.Order
		want bool
	}{
		"vencido":                {orders.Order{Status: orders.StatusPending, ExpiresAt: late}, true},
		"vencido, já gravado":    {orders.Order{Status: orders.StatusExpired, ExpiresAt: late}, true},
		"vencido com Pix gerado": {orders.Order{Status: orders.StatusPending, ExpiresAt: late, MP: orders.MP{Status: "pending", Method: "pix", Attempts: attempt("pending"), Pix: &orders.PixCharge{PaymentID: 1, Code: "x", ExpiresAt: late}}}, true},
		"vencido, Pix cancelado": {orders.Order{Status: orders.StatusPending, ExpiresAt: late, MP: orders.MP{Status: "cancelled", Attempts: attempt("cancelled")}}, true},

		"recusado no site, reserva solta": {orders.Order{Status: orders.StatusFailed, ExpiresAt: open, MP: orders.MP{Status: "rejected", SiteCardTries: 1, Attempts: attempt("rejected")}}, true},
		"recusado, reserva já vencida":    {orders.Order{Status: orders.StatusFailed, ExpiresAt: late, MP: orders.MP{Status: "rejected", HeldAfterRefusal: true, Attempts: attempt("rejected")}}, true},
		"recusado que segura a reserva":   {orders.Order{Status: orders.StatusFailed, ExpiresAt: open, MP: orders.MP{Status: "rejected", HeldAfterRefusal: true, Attempts: attempt("rejected")}}, false},

		"recusado, pago com valor diferente":      {orders.Order{Status: orders.StatusFailed, ExpiresAt: late, MP: orders.MP{Status: "approved"}}, false},
		"valor diferente, e outra recusa depois":  {orders.Order{Status: orders.StatusFailed, ExpiresAt: late, MP: orders.MP{Status: "rejected", Attempts: append(attempt("approved"), orders.PaymentAttempt{PaymentID: 2, Status: "rejected"})}}, false},
		"vencido, aprovado achado na consulta":    {orders.Order{Status: orders.StatusPending, ExpiresAt: late, MP: orders.MP{Attempts: attempt("approved")}}, false},
		"vencido, cartão em aberto":               {orders.Order{Status: orders.StatusPending, ExpiresAt: late, MP: orders.MP{SiteCardTries: 1, SiteCardOpen: &orders.SiteCardSend{Key: "k"}}}, false},
		"recusado, cartão em aberto":              {orders.Order{Status: orders.StatusFailed, ExpiresAt: late, MP: orders.MP{Status: "rejected", SiteCardTries: 2, SiteCardOpen: &orders.SiteCardSend{Key: "k"}}}, false},
		"vencido, cartão do site em análise":      {orders.Order{Status: orders.StatusPending, ExpiresAt: late, MP: orders.MP{Status: "in_process", SiteCardOpen: &orders.SiteCardSend{Key: "k", PaymentID: 1}}}, false},
		"vencido, em análise na página do MP":     {orders.Order{Status: orders.StatusPending, ExpiresAt: late, MP: orders.MP{Status: "in_process", Attempts: attempt("in_process")}}, false},
		"vencido, uma tentativa ainda em análise": {orders.Order{Status: orders.StatusPending, ExpiresAt: late, MP: orders.MP{Status: "pending", Attempts: append(attempt("in_process"), orders.PaymentAttempt{PaymentID: 2, Status: "pending"})}}, false},
		"vencido, item vendido no balcão":         {orders.Order{Status: orders.StatusPending, ExpiresAt: late, CounterSoldAt: late}, false},
		"recusado, item vendido no balcão":        {orders.Order{Status: orders.StatusFailed, ExpiresAt: late, CounterSoldAt: late, MP: orders.MP{Status: "rejected"}}, false},
		"cancelado à mão":                         {orders.Order{Status: orders.StatusCancelled, ExpiresAt: late}, false},
		"cancelado, trocado por um pedido novo":   {orders.Order{Status: orders.StatusCancelled, ExpiresAt: late, SupersededBy: 9}, false},
		"cancelado, o pedido anterior foi pago":   {orders.Order{Status: orders.StatusCancelled, ExpiresAt: late, ReplacedBy: 3}, false},
		"pendente":                                {orders.Order{Status: orders.StatusPending, ExpiresAt: open}, false},
		"pendente, no instante em que vence":      {orders.Order{Status: orders.StatusPending, ExpiresAt: now}, false},
		"pago":                                    {orders.Order{Status: orders.StatusPaid, ExpiresAt: late}, false},
		"enviado":                                 {orders.Order{Status: orders.StatusShipped, ExpiresAt: late}, false},
		"entregue":                                {orders.Order{Status: orders.StatusDelivered, ExpiresAt: late}, false},
		"devolvido":                               {orders.Order{Status: orders.StatusRefunded, ExpiresAt: late}, false},
		"sem estoque depois de pago":              {orders.Order{Status: orders.StatusOversold, ExpiresAt: late}, false},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			tc.o.Lines = []orders.Line{
				{SKU: "carta-1", Name: "Carta", Kind: "single", Qty: 2, UnitBRL: 10},
				{SKU: "kit-3", StockSKU: "booster", Units: 3, Name: "Kit 3", Kind: "sealed", Qty: 1, UnitBRL: 80},
			}
			v := publicView(tc.o, now, nil)
			want := []string{"", ""}
			if tc.want {
				want = []string{"carta-1", "kit-3"}
			}
			if got := []string{v.Lines[0].SKU, v.Lines[1].SKU}; !reflect.DeepEqual(got, want) {
				t.Fatalf("SKUs = %q, quero %q", got, want)
			}
			raw, err := json.Marshal(v.Lines)
			if err != nil {
				t.Fatal(err)
			}
			if !tc.want && strings.Contains(string(raw), `"sku"`) {
				t.Fatalf("sem compra de novo, o campo não pode existir: %s", raw)
			}
			if strings.Contains(string(raw), "booster") {
				t.Fatalf("o SKU da unidade do kit não vai na página: %s", raw)
			}
		})
	}
}

// Do pedido ao vencimento pela rota da página: o kit volta com o SKU do kit, e a única
// diferença nas linhas é o campo sku.
func TestPaginaDoVencidoTrazOSKUDoKit(t *testing.T) {
	k := kitServer(t)
	o := k.placeOrder(t, kitOrderBody(0, orderLine(k.kit3.SKU, 2, 8000), orderLine(packSKU, 1, 3000)))
	lines := func() []map[string]any {
		rec := k.do(t, http.MethodGet, "/api/orders/"+o.ID, nil, storefrontHeaders())
		var page struct {
			Lines []map[string]any `json:"lines"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &page); err != nil || len(page.Lines) != 2 {
			t.Fatalf("%d %s", rec.Code, rec.Body)
		}
		return page.Lines
	}
	before := lines()
	k.expire(t, o.ID)
	after := lines()
	for i, sku := range []string{k.kit3.SKU, packSKU} {
		if after[i]["sku"] != sku {
			t.Fatalf("linha %d: sku %v, quero %s", i, after[i]["sku"], sku)
		}
		delete(after[i], "sku")
	}
	if !reflect.DeepEqual(before, after) {
		t.Fatalf("mudou mais que o sku:\nantes  %v\ndepois %v", before, after)
	}
}

// Pago com valor diferente, pelo aviso do Mercado Pago: a pessoa já pagou.
func TestPagoComValorDiferenteNaoOfereceComprarDeNovo(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	f.gw.payments[7] = mercadopago.Payment{ID: 7, Status: "approved", ExternalReference: o.ID, AmountBRL: 1, Method: "pix"}
	f.notify(t, 7)
	f.expire(t, o.ID)
	page, raw := f.public(t, o.ID)
	if page.Status != orders.StatusFailed || strings.Contains(raw, `"sku"`) {
		t.Fatalf("situação %s, página %s", page.Status, raw)
	}
}
