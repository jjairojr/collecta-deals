package api

import (
	"errors"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"opdeals/internal/shipping"
)

// quoteCase é uma cotação de /api/frete com a resposta exata que a main dava antes do
// lote 287 (G875). O teste da resposta roda igual na main, sem nada do lote.
type quoteCase struct {
	name   string
	prep   func(*checkoutFixture)
	body   any
	status int
	reply  string
	log    string // linha de log esperada (lote 287), sem "[CHECKOUT] "
}

func quoteBody(cep string, qty int) map[string]any {
	return map[string]any{"cep": cep, "lines": []map[string]any{{"sku": teachSKU, "qty": qty, "unitCents": 25000}}}
}

var quoteCases = []quoteCase{
	{
		name: "SP", body: quoteBody("01310-100", 1), status: 200,
		reply: `{"services":[{"serviceID":17,"name":"Mini Envios","company":"Correios","priceBRL":12,"deliveryDays":9},{"serviceID":2,"name":"SEDEX","company":"Correios","priceBRL":35.1,"deliveryDays":3},{"serviceID":-1,"name":"Retirar em mãos","company":"Goiânia","priceBRL":0,"deliveryDays":0},{"serviceID":-2,"name":"Juntar com outro pedido","company":"Collecta","priceBRL":0,"deliveryDays":0}]}`,
		log:   "cotação: uf=SP retirada=não erro=- opções=Correios Mini Envios | Correios SEDEX | Retirar em mãos | Juntar com outro pedido",
	},
	{
		name: "Goiânia", prep: withPAC, body: quoteBody("74180-015", 1), status: 200,
		reply: `{"services":[{"serviceID":17,"name":"Mini Envios","company":"Correios","priceBRL":12,"deliveryDays":9},{"serviceID":1,"name":"PAC","company":"Correios","priceBRL":19.9,"deliveryDays":8},{"serviceID":2,"name":"SEDEX","company":"Correios","priceBRL":35.1,"deliveryDays":3},{"serviceID":-1,"name":"Retirar em mãos","company":"Goiânia","priceBRL":0,"deliveryDays":0},{"serviceID":-2,"name":"Juntar com outro pedido","company":"Collecta","priceBRL":0,"deliveryDays":0}]}`,
		log:   "cotação: uf=GO retirada=não erro=- opções=Correios Mini Envios | Correios PAC | Correios SEDEX | Retirar em mãos | Juntar com outro pedido",
	},
	{
		name: "Manaus", body: quoteBody("69005-000", 1), status: 200,
		reply: `{"services":[{"serviceID":17,"name":"Mini Envios","company":"Correios","priceBRL":12,"deliveryDays":9},{"serviceID":2,"name":"SEDEX","company":"Correios","priceBRL":35.1,"deliveryDays":3},{"serviceID":-1,"name":"Retirar em mãos","company":"Goiânia","priceBRL":0,"deliveryDays":0},{"serviceID":-2,"name":"Juntar com outro pedido","company":"Collecta","priceBRL":0,"deliveryDays":0}]}`,
		log:   "cotação: uf=AM retirada=não erro=- opções=Correios Mini Envios | Correios SEDEX | Retirar em mãos | Juntar com outro pedido",
	},
	{
		name: "retirada sem CEP", body: quoteBody("", 1), status: 200,
		reply: `{"services":[{"serviceID":-1,"name":"Retirar em mãos","company":"Goiânia","priceBRL":0,"deliveryDays":0},{"serviceID":-2,"name":"Juntar com outro pedido","company":"Collecta","priceBRL":0,"deliveryDays":0}]}`,
		log:   "cotação: uf=- retirada=sim erro=- opções=Retirar em mãos | Juntar com outro pedido",
	},
	{
		name: "CEP com 7 dígitos", body: quoteBody("7418001", 1), status: 400,
		reply: `{"error":"cep inválido"}`,
		log:   "cotação: uf=- retirada=não erro=cep_invalido opções=-",
	},
	{
		name: "CEP abaixo de 01000", body: quoteBody("00000-000", 1), status: 200,
		prep:  func(f *checkoutFixture) { f.quoter.err = fmt.Errorf("melhor envio: %w", shipping.ErrCEP) },
		reply: `{"services":[{"serviceID":-1,"name":"Retirar em mãos","company":"Goiânia","priceBRL":0,"deliveryDays":0},{"serviceID":-2,"name":"Juntar com outro pedido","company":"Collecta","priceBRL":0,"deliveryDays":0}]}`,
		log:   "cotação: uf=invalido retirada=não erro=cep_recusado opções=Retirar em mãos | Juntar com outro pedido",
	},
	{
		name: "transportadora fora", body: quoteBody("04538-132", 1), status: 200,
		prep:  func(f *checkoutFixture) { f.quoter.err = errors.New("melhor envio: HTTP 503 para 04538132") },
		reply: `{"carriersFailed":true,"services":[{"serviceID":-1,"name":"Retirar em mãos","company":"Goiânia","priceBRL":0,"deliveryDays":0},{"serviceID":-2,"name":"Juntar com outro pedido","company":"Collecta","priceBRL":0,"deliveryDays":0}]}`,
		log:   "cotação: uf=SP retirada=não erro=transportadora opções=Retirar em mãos | Juntar com outro pedido",
	},
	{
		name: "sem entrega no CEP", body: quoteBody("69900-000", 1), status: 200,
		prep:  func(f *checkoutFixture) { f.quoter.list = []shipping.Service{} },
		reply: `{"services":[{"serviceID":-1,"name":"Retirar em mãos","company":"Goiânia","priceBRL":0,"deliveryDays":0},{"serviceID":-2,"name":"Juntar com outro pedido","company":"Collecta","priceBRL":0,"deliveryDays":0}]}`,
		log:   "cotação: uf=AC retirada=não erro=sem_entrega opções=Retirar em mãos | Juntar com outro pedido",
	},
	{
		name: "frete desligado", body: quoteBody("01310-100", 1), status: 200,
		prep:  func(f *checkoutFixture) { f.s.Checkout.Quoter = nil },
		reply: `{"services":[{"serviceID":-1,"name":"Retirar em mãos","company":"Goiânia","priceBRL":0,"deliveryDays":0},{"serviceID":-2,"name":"Juntar com outro pedido","company":"Collecta","priceBRL":0,"deliveryDays":0}]}`,
		log:   "cotação: uf=SP retirada=não erro=frete_desligado opções=Retirar em mãos | Juntar com outro pedido",
	},
	{
		name: "pagamento inválido", status: 400,
		body:  map[string]any{"cep": "01310-100", "paymentMethod": "boleto", "lines": []map[string]any{{"sku": teachSKU, "qty": 1, "unitCents": 25000}}},
		reply: `{"error":"forma de pagamento inválida"}`,
		log:   "cotação: uf=SP retirada=não erro=pagamento_invalido opções=-",
	},
	{
		name: "corpo que não é JSON", body: "não é json", status: 400,
		reply: `{"error":"json: cannot unmarshal string into Go value of type struct { CEP string \"json:\\\"cep\\\"\"; Lines []api.orderLineInput \"json:\\\"lines\\\"\"; PaymentMethod string \"json:\\\"paymentMethod\\\"\"; CollectaUserID string \"json:\\\"collectaUserId\\\"\" }"}`,
		log:   "cotação: uf=- retirada=- erro=pedido_invalido opções=-",
	},
}

// A resposta de cada cotação é a mesma, byte a byte, da main antes do lote 287.
func TestShippingQuoteReplyUnchanged(t *testing.T) {
	for _, c := range quoteCases {
		t.Run(c.name, func(t *testing.T) {
			f := checkoutServer(t)
			if c.prep != nil {
				c.prep(f)
			}
			var rec int
			var got string
			captureStdout(t, func() {
				r := f.do(t, http.MethodPost, "/api/shipping/quote", c.body, storefrontHeaders())
				rec, got = r.Code, strings.TrimSuffix(r.Body.String(), "\n")
			})
			if rec != c.status || got != c.reply {
				t.Fatalf("status %d (quer %d)\nresposta: %s\nquer:     %s", rec, c.status, got, c.reply)
			}
		})
	}
}
