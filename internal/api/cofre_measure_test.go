package api

import (
	"strings"
	"testing"
	"time"

	"opdeals/internal/orders"
)

// O pedido que só cobra o frete do "Enviar meu cofre" não é venda: fica fora do
// Purchase do Meta e do GA, também quando é reembolsado. As cartas contaram quando
// entraram no cofre e seguem contando uma vez só, pelo pedido delas.
func TestVaultFreightIsNotASale(t *testing.T) {
	f := vaultServer(t)
	a := f.buy(t, vaultLine(f.zoroSKU, 1, 8000))
	rec := f.ship(t, []int{a.Number}, 17, 12)
	freightID := mustDecodeID(t, rec.Body.Bytes())
	f.pay(t, freightID)

	if freight := mustGet(t, f, freightID); paidSale(freight) {
		t.Fatalf("frete do cofre contou como venda: %+v", freight)
	}
	if !paidSale(mustGet(t, f, a.ID)) {
		t.Fatal("o pedido das cartas segue sendo venda")
	}

	now := time.Now()
	sales, _, err := f.s.metaSales(now.Add(-24*time.Hour), now)
	if err != nil {
		t.Fatal(err)
	}
	var ids []string
	for _, s := range sales {
		ids = append(ids, s.id)
	}
	if len(ids) != 1 || ids[0] != "pedido-"+a.ID {
		t.Fatalf("Purchase do Meta = %v, quer só o pedido das cartas", ids)
	}

	ga := &orders.AdsContext{GAClientID: "111.222", GASessionID: "1"}
	for _, id := range []string{a.ID, freightID} {
		if _, err := f.s.Checkout.Orders.Update(id, func(o *orders.Order) { o.Ads = ga }); err != nil {
			t.Fatal(err)
		}
	}
	gaSends := func() []string {
		all, err := f.s.Checkout.Orders.List()
		if err != nil {
			t.Fatal(err)
		}
		hits, _ := gaHits(all, time.Now())
		var got []string
		for _, h := range hits {
			body, err := h.Payload()
			if err != nil {
				t.Fatal(err)
			}
			if strings.Contains(string(body), freightID) {
				got = append(got, h.Key)
			}
		}
		return got
	}
	if got := gaSends(); len(got) != 0 {
		t.Fatalf("GA recebeu o frete do cofre: %v", got)
	}
	if _, err := f.s.Checkout.Orders.Update(freightID, func(o *orders.Order) { o.Status = orders.StatusRefunded }); err != nil {
		t.Fatal(err)
	}
	if got := gaSends(); len(got) != 0 {
		t.Fatalf("GA recebeu o reembolso do frete do cofre: %v", got)
	}
}

func mustDecodeID(t *testing.T, body []byte) string {
	t.Helper()
	i := strings.Index(string(body), `"id":"`)
	if i < 0 {
		t.Fatalf("sem id: %s", body)
	}
	rest := string(body)[i+6:]
	return rest[:strings.Index(rest, `"`)]
}
