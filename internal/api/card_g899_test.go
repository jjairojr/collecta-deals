package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
)

// G899: falha ao gravar o pedido antes da cobrança não cobra e diz que não cobrou. Antes
// saía 500 em texto puro, sem log, e o site mostrava "pode ter sido aprovado".
func TestCardStoreWriteErrorSaysNotCharged(t *testing.T) {
	f, gw := cardServer(t, true, "APP_USR-pub")
	lock := readOnlyOrders(t, f)
	id := createCardOrder(t, f, cardOrderBody()).ID
	before, err := f.s.Checkout.Orders.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	lock()

	var code int
	var body, ctype string
	logged := captureStdout(t, func() {
		rec := f.do(t, http.MethodPost, "/api/orders/"+id+"/card", payBody(1), storefrontHeaders())
		code, body, ctype = rec.Code, rec.Body.String(), rec.Header().Get("Content-Type")
	})

	if code != http.StatusServiceUnavailable || !strings.HasPrefix(ctype, "application/json") {
		t.Fatalf("resposta %d %q: %s", code, ctype, body)
	}
	var got map[string]any
	if err := json.Unmarshal([]byte(body), &got); err != nil {
		t.Fatalf("não é JSON: %s", body)
	}
	if got["error"] != errInternal || got["mayHaveCharged"] != false {
		t.Fatalf("corpo %s", body)
	}
	if strings.Contains(body, "permission denied") {
		t.Fatalf("texto do sistema na resposta: %s", body)
	}
	if len(gw.inputs) != 0 {
		t.Fatalf("chamou a cobrança %d vez(es)", len(gw.inputs))
	}
	if !strings.Contains(logged, fmt.Sprintf("cartão no site pedido #%d:", before.Number)) || strings.Contains(logged, id) {
		t.Fatalf("log sem o número ou com o id: %q", logged)
	}
	after, err := f.s.Checkout.Orders.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	if after.MP.SiteCardTries != before.MP.SiteCardTries || after.MP.SiteCardOpen != nil {
		t.Fatalf("pedido mudou: tentativas %d, envio %v", after.MP.SiteCardTries, after.MP.SiteCardOpen)
	}
}
