package api

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"opdeals/internal/shipping"
)

// G1275a: a Melhor Envio responde 200 com todos os serviços em erro passageiro. A
// cotação diz carriersFailed, como num 503, e não "sem entrega no CEP".
func TestShippingQuoteAllServicesFailingTellsCarrierFailure(t *testing.T) {
	f := checkoutServer(t)
	me := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, `[
			{"id":1,"name":"PAC","company":{"name":"Correios"},"error":"Serviço temporariamente indisponível."},
			{"id":2,"name":"SEDEX","company":{"name":"Correios"},"error":"Serviço temporariamente indisponível."},
			{"id":17,"name":"Mini Envios","company":{"name":"Correios"},"error":"Serviço temporariamente indisponível."},
			{"id":3,"name":".Package","company":{"name":"Jadlog"},"error":"Erro ao calcular."}]`)
	}))
	defer me.Close()
	f.s.Checkout.Quoter = shipping.NewMelhorEnvio(me.URL, "t", "loja@example.com")

	var rec *httptest.ResponseRecorder
	captureStdout(t, func() {
		rec = f.do(t, http.MethodPost, "/api/shipping/quote", quoteBody("01310-100", 1), storefrontHeaders())
	})
	var out quoteReply
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusOK {
		t.Fatalf("%d %s", rec.Code, rec.Body.String())
	}
	if out.CarriersFailed == nil || !*out.CarriersFailed {
		t.Fatalf("quer carriersFailed: %s", rec.Body.String())
	}
	if len(out.Services) != 2 || out.Services[0].ID != shipping.PickupServiceID || out.Services[1].ID != shipping.JoinServiceID {
		t.Fatalf("quer só retirada e juntar: %+v", out.Services)
	}
}

type shippingChangedReply struct {
	Error          string `json:"error"`
	CarriersFailed *bool  `json:"carriersFailed"`
	ServiceGone    *bool  `json:"serviceGone"`
}

// G1275 (opcional no 409): serviceGone diz que o serviço escolhido sumiu da cotação
// nova. Preço mudado no mesmo serviço e transportadora fora não levam serviceGone.
func TestOrderShippingChangedTellsServiceGone(t *testing.T) {
	order := func(t *testing.T, f *checkoutFixture, serviceID int, price float64) shippingChangedReply {
		t.Helper()
		b := validOrderBody(1, 25000)
		b["shipping"] = map[string]interface{}{"serviceID": serviceID, "priceBRL": price}
		rec := f.do(t, http.MethodPost, "/api/orders", b, storefrontHeaders())
		var out shippingChangedReply
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusConflict || out.Error != "shipping_changed" {
			t.Fatalf("%d %s", rec.Code, rec.Body.String())
		}
		return out
	}

	t.Run("serviço sumiu", func(t *testing.T) {
		out := order(t, checkoutServer(t), 1, 19.9) // PAC não veio na cotação nova
		if out.ServiceGone == nil || !*out.ServiceGone || out.CarriersFailed != nil {
			t.Fatalf("quer serviceGone sem carriersFailed: %+v", out)
		}
	})
	t.Run("só o preço mudou", func(t *testing.T) {
		out := order(t, checkoutServer(t), 2, 12) // SEDEX existe, a 35,10
		if out.ServiceGone != nil {
			t.Fatalf("serviço existe, sem serviceGone: %+v", out)
		}
	})
	t.Run("transportadora fora", func(t *testing.T) {
		f := checkoutServer(t)
		f.quoter.err = errors.New("melhor envio: timeout")
		out := order(t, f, 17, 12)
		if out.ServiceGone != nil || out.CarriersFailed == nil || !*out.CarriersFailed {
			t.Fatalf("quer carriersFailed sem serviceGone: %+v", out)
		}
	})
}

// O mesmo no envio do cofre.
func TestVaultShipShippingChangedTellsServiceGone(t *testing.T) {
	f := vaultServer(t)
	a := f.buy(t, vaultLine(f.zoroSKU, 1, 8000))
	rec := f.ship(t, []int{a.Number}, 1, 19.9)
	var out shippingChangedReply
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusConflict || out.Error != "shipping_changed" {
		t.Fatalf("%d %s", rec.Code, rec.Body.String())
	}
	if out.ServiceGone == nil || !*out.ServiceGone {
		t.Fatalf("quer serviceGone: %s", rec.Body.String())
	}
	rec = f.ship(t, []int{a.Number}, 17, 30)
	if rec.Code != http.StatusConflict || strings.Contains(rec.Body.String(), "serviceGone") {
		t.Fatalf("preço mudado, sem serviceGone: %d %s", rec.Code, rec.Body.String())
	}
}
