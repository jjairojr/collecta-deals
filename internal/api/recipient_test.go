package api

import (
	"bytes"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"opdeals/internal/logx"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/shipping"
)

const giftName = "Maria Presenteada"

func giftOrderBody(recipient string) map[string]interface{} {
	b := validOrderBody(1, 25000)
	b["address"] = map[string]string{
		"cep": "04538-132", "street": "Av. Faria Lima", "number": "1000", "district": "Itaim", "city": "São Paulo", "state": "sp",
		"recipient": recipient,
	}
	return b
}

// Quem recebe é gravado limpo, aparece no painel e na página do pedido, e não
// sai para o Mercado Pago nem para o log.
func TestOrderRecipientStoredShownNotLeaked(t *testing.T) {
	f := checkoutServer(t)
	var logs bytes.Buffer
	f.s.Checkout.Log = logx.New(&logs)
	f.s.Checkout.Orders = orders.NewStore(filepath.Join(t.TempDir(), "orders.json"), logx.New(&logs))
	log.SetOutput(&logs)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	// logCheckout escreve na saída padrão
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	stdout := os.Stdout
	os.Stdout = w
	done := make(chan struct{})
	go func() { io.Copy(&logs, r); close(done) }()
	restore := func() {
		if os.Stdout == w {
			os.Stdout = stdout
			w.Close()
			<-done
		}
	}
	t.Cleanup(restore)

	rec := f.do(t, http.MethodPost, "/api/orders", giftOrderBody("  Maria \n Presenteada\u0007 "), storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("create: %d %s", rec.Code, rec.Body.String())
	}
	all, _ := f.s.Checkout.Orders.List()
	o := all[0]
	if o.Address.Recipient != giftName || o.Buyer.Name != "Ana Souza" {
		t.Fatalf("recipient = %q buyer = %q", o.Address.Recipient, o.Buyer.Name)
	}

	pref := f.gw.prefs[0]
	if pref.Payer.Name != "Ana Souza" {
		t.Fatalf("Mercado Pago recebe quem comprou: %+v", pref.Payer)
	}
	if want := (mercadopago.Address{ZipCode: "04538132", Street: "Av. Faria Lima", Number: "1000", City: "São Paulo", State: "SP"}); pref.Address != want {
		t.Fatalf("address = %+v", pref.Address)
	}

	admin := f.do(t, http.MethodGet, "/api/orders", nil, map[string]string{"X-Admin-Token": "admin"})
	if !strings.Contains(admin.Body.String(), `"recipient":"`+giftName+`"`) {
		t.Fatalf("painel sem quem recebe: %s", admin.Body.String())
	}
	public := f.do(t, http.MethodGet, "/api/orders/"+o.ID, nil, nil).Body.String()
	if !strings.Contains(public, `"recipientFirstName":"Maria"`) || !strings.Contains(public, `"firstName":"Ana"`) || strings.Contains(public, "Presenteada") {
		t.Fatalf("página do pedido: só o primeiro nome de quem recebe: %s", public)
	}

	// pago, para passar pelos logs do aviso do Mercado Pago também
	f.gw.payments[31] = mercadopago.Payment{ID: 31, Status: "approved", ExternalReference: o.ID, AmountBRL: 1, Method: "pix"}
	f.webhook(t, "31", testWebhookSecret)
	restore()
	if !strings.Contains(logs.String(), "[CHECKOUT]") {
		t.Fatal("o teste precisa de alguma linha de log para valer")
	}
	for _, part := range []string{"Maria", "Presenteada"} {
		if strings.Contains(logs.String(), part) {
			t.Fatalf("nome de quem recebe no log: %s", logs.String())
		}
	}
}

func TestOrderRecipientEmptyTooLongAndPickup(t *testing.T) {
	f := checkoutServer(t)
	rec := f.do(t, http.MethodPost, "/api/orders", giftOrderBody(strings.Repeat("a", orders.MaxRecipientLen+1)), storefrontHeaders())
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "quem recebe") {
		t.Fatalf("too long: %d %s", rec.Code, rec.Body.String())
	}
	if all, _ := f.s.Checkout.Orders.List(); len(all) != 0 {
		t.Fatalf("recusado não grava pedido: %+v", all)
	}

	empty := f.createOrder(t)
	if empty.Address.Recipient != "" {
		t.Fatalf("sem campo, recipient = %q", empty.Address.Recipient)
	}
	if body := f.do(t, http.MethodGet, "/api/orders/"+empty.ID, nil, nil).Body.String(); strings.Contains(body, "recipient") {
		t.Fatalf("pedido sem quem recebe não leva a chave: %s", body)
	}

	same := f.do(t, http.MethodPost, "/api/orders", giftOrderBody(" ana  SOUZA "), storefrontHeaders())
	if same.Code != http.StatusOK {
		t.Fatalf("same name: %d %s", same.Code, same.Body.String())
	}
	for _, o := range mustList(t, f) {
		if o.Address.Recipient != "" {
			t.Fatalf("nome igual ao de quem compra fica vazio: %+v", o.Address)
		}
	}

	pickup := giftOrderBody(giftName)
	pickup["shipping"] = map[string]interface{}{"serviceID": shipping.PickupServiceID, "priceBRL": 0}
	if rec := f.do(t, http.MethodPost, "/api/orders", pickup, storefrontHeaders()); rec.Code != http.StatusOK {
		t.Fatalf("pickup: %d %s", rec.Code, rec.Body.String())
	}
	for _, o := range mustList(t, f) {
		if o.Shipping.ServiceID == shipping.PickupServiceID && o.Address.Recipient != "" {
			t.Fatalf("retirada não guarda quem recebe: %+v", o.Address)
		}
	}
}

func mustList(t *testing.T, f *checkoutFixture) []orders.Order {
	t.Helper()
	all, err := f.s.Checkout.Orders.List()
	if err != nil {
		t.Fatal(err)
	}
	return all
}
