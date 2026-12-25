package api

import (
	"errors"
	"net/http"
	"strings"
	"testing"

	"opdeals/internal/collecta"
)

// G1113: cada recusa do POST /api/orders deixa 1 linha [CHECKOUT] com o status, o código e o
// número de itens, sem dado do comprador. A resposta segue a de antes.
func TestOrderRefusalLogsOneLine(t *testing.T) {
	cases := []struct {
		name   string
		edit   func(b map[string]interface{})
		status int
		body   string // começo do corpo, igual ao de antes do G1113
		line   string
	}{
		{"cpf inválido", func(b map[string]interface{}) {
			b["buyer"].(map[string]string)["cpf"] = "111.111.111-12"
		}, http.StatusBadRequest, `{"error":"cpf inválido"}`, "400 cpf_invalido, itens=1"},
		{"frete mudou", func(b map[string]interface{}) {
			b["shipping"] = map[string]interface{}{"serviceID": 17, "priceBRL": 99}
		}, http.StatusConflict, `{"error":"shipping_changed","services":[`, "409 shipping_changed, itens=1"},
		{"quantidade acima do limite", func(b map[string]interface{}) {
			b["lines"] = []map[string]interface{}{{"sku": teachSKU, "qty": 999, "unitCents": 25000}}
		}, http.StatusBadRequest, `{"error":"quantidade inválida para ` + teachSKU + `"}`, "400 quantidade_invalida, itens=1"},
		{"preço mudou", func(b map[string]interface{}) {
			b["lines"] = []map[string]interface{}{{"sku": teachSKU, "qty": 1, "unitCents": 1}}
		}, http.StatusConflict, `{"error":"price_changed","lines":[`, "409 price_changed, itens=1"},
		{"json com tipo errado", func(b map[string]interface{}) {
			b["lines"] = []map[string]interface{}{{"sku": teachSKU, "qty": "2", "unitCents": 25000}}
		}, http.StatusBadRequest, `{"error":"json: cannot unmarshal string into Go struct field`, "400 json_invalido, itens=1"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f := checkoutServer(t)
			b := validOrderBody(1, 25000)
			c.edit(b)
			var code int
			var body string
			log := captureStdout(t, func() {
				rec := f.do(t, http.MethodPost, "/api/orders", b, storefrontHeaders())
				code, body = rec.Code, rec.Body.String()
			})
			if code != c.status || !strings.HasPrefix(body, c.body) {
				t.Fatalf("resposta mudou: %d %s", code, body)
			}
			want := "[CHECKOUT] pedido recusado: " + c.line + "\n"
			if strings.Count(log, "[CHECKOUT]") != 1 || !strings.Contains(log, want) {
				t.Fatalf("log = %q, quero %q", log, want)
			}
			checkNoPrivate(t, log)
			for _, private := range []string{"111.111.111-12", "11111111112", "teach", "op16"} {
				if strings.Contains(log, private) {
					t.Fatalf("o log mostra %q: %q", private, log)
				}
			}
			if all, _ := f.s.Checkout.Orders.List(); len(all) != 0 {
				t.Fatalf("a recusa gravou pedido: %+v", all)
			}
		})
	}
}

// O cupom recusado pelo app (409) também deixa a linha, sem a mensagem do app. A falha de
// rede (502) segue só com a linha de antes, sem a de recusa.
func TestOrderCouponRefusalLogs(t *testing.T) {
	cases := []struct {
		name    string
		err     error
		status  int
		want    string
		refused bool
	}{
		{"recusado", &collecta.APIError{Status: http.StatusNotFound, Message: "Cupom não encontrado"}, http.StatusConflict, "[CHECKOUT] pedido recusado: 409 coupon_invalid, itens=1\n", true},
		{"rede", errors.New("dial tcp: timeout"), http.StatusBadGateway, "[CHECKOUT] reserva de cupons pedido #1: dial tcp: timeout\n", false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f, fc := couponServer(t)
			fc.reserveErr = c.err
			var code int
			log := captureStdout(t, func() {
				code = f.do(t, http.MethodPost, "/api/orders", couponBody(1, 25000, "c1"), storefrontHeaders()).Code
			})
			if code != c.status {
				t.Fatalf("status %d", code)
			}
			if strings.Count(log, "[CHECKOUT]") != 1 || !strings.Contains(log, c.want) {
				t.Fatalf("log = %q", log)
			}
			if strings.Contains(log, "pedido recusado") != c.refused || strings.Contains(log, "Cupom não encontrado") {
				t.Fatalf("log = %q", log)
			}
			checkNoPrivate(t, log)
		})
	}
}

// O pedido criado segue com a linha de sempre, sem linha de recusa.
func TestOrderCreatedLogsNoRefusal(t *testing.T) {
	f := checkoutServer(t)
	log := captureStdout(t, func() { f.createOrder(t) })
	if strings.Count(log, "[CHECKOUT] pedido #1 criado: ") != 1 || strings.Contains(log, "recusado") {
		t.Fatalf("log = %q", log)
	}
	checkNoPrivate(t, log)
}

// O código vem de uma lista fechada: texto livre nunca vai ao log.
func TestRefusalCode(t *testing.T) {
	for msg, want := range map[string]string{
		"cpf inválido":                    "cpf_invalido",
		"e-mail inválido":                 "email_invalido",
		"endereço incompleto":             "endereco_incompleto",
		"cupons demais":                   "cupons_demais",
		"carrinho vazio":                  "carrinho_vazio",
		"item repetido ou sem sku":        "item_repetido",
		"quantidade inválida para a|b":    "quantidade_invalida",
		"nome de quem recebe muito longo": "recebedor_longo",
		"price_changed":                   "price_changed",
		"coupon_invalid":                  "coupon_invalid",
		"json: cannot unmarshal string":   "pedido_invalido",
		"Ana Souza":                       "pedido_invalido",
		"ana@example.com":                 "pedido_invalido",
		"52998224725":                     "pedido_invalido",
		"":                                "pedido_invalido",
		"um_codigo_comprido_demais_para_ser_codigo": "pedido_invalido",
	} {
		if got := refusalCode(msg); got != want {
			t.Errorf("refusalCode(%q) = %q, quero %q", msg, got, want)
		}
	}
}

// A chave do site errada recusa o pedido sem ler o corpo: a linha diz só isso, sem o
// valor do cabeçalho, e a resposta segue o "unauthorized" de antes.
func TestOrderWrongStorefrontTokenLogs(t *testing.T) {
	f := checkoutServer(t)
	var code int
	var body string
	log := captureStdout(t, func() {
		rec := f.do(t, http.MethodPost, "/api/orders", validOrderBody(1, 25000), map[string]string{"X-Storefront-Token": "chave-errada-9"})
		code, body = rec.Code, rec.Body.String()
	})
	if code != http.StatusUnauthorized || body != "unauthorized\n" {
		t.Fatalf("resposta mudou: %d %q", code, body)
	}
	if strings.Count(log, "[CHECKOUT]") != 1 || !strings.Contains(log, "[CHECKOUT] pedido recusado: 401 token_invalido, itens=0\n") || strings.Contains(log, "chave-errada-9") {
		t.Fatalf("log = %q", log)
	}
	checkNoPrivate(t, log)
}
