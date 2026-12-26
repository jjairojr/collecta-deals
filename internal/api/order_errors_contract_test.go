package api

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"testing"

	"opdeals/internal/orders"
)

// G1189: o checkout do site (storefront/lib/checkout.ts, ORDER_ERRORS) troca a string
// exata que o servidor devolve em {"error": ...} por um texto claro. Não há contrato além
// da própria string: mudar uma letra aqui faz o cliente ver "Tente de novo em instantes".
// Estes testes travam cada recusa de dado do cliente e exigem que ela exista no site.

// storefrontOrderErrorKeys lê as chaves de ORDER_ERRORS no código do site.
func storefrontOrderErrorKeys(t *testing.T) map[string]bool {
	t.Helper()
	src, err := os.ReadFile(filepath.Join("..", "..", "storefront", "lib", "checkout.ts"))
	if err != nil {
		t.Fatalf("ler checkout.ts do site: %v", err)
	}
	block := regexp.MustCompile(`(?s)const ORDER_ERRORS[^=]*=\s*\{(.*?)\n\};`).FindSubmatch(src)
	if block == nil {
		t.Fatal("ORDER_ERRORS não encontrado em storefront/lib/checkout.ts")
	}
	keys := map[string]bool{}
	keyRe := regexp.MustCompile(`(?m)^\s*(?:"([^"]+)"|([A-Za-z_][A-Za-z0-9_]*))\s*:`)
	for _, m := range keyRe.FindAllSubmatch(block[1], -1) {
		if len(m[1]) > 0 {
			keys[string(m[1])] = true
		} else {
			keys[string(m[2])] = true
		}
	}
	if len(keys) == 0 {
		t.Fatal("ORDER_ERRORS sem chaves")
	}
	return keys
}

func TestValidateBuyerErrorStrings(t *testing.T) {
	ok := orders.Buyer{Name: "Ana Souza", Email: "ana@example.com", Phone: "(11) 99999-8888", CPF: "529.982.247-25"}
	cases := []struct {
		name string
		edit func(*orders.Buyer)
		want string
	}{
		{"válido", func(*orders.Buyer) {}, ""},
		{"nome curto", func(b *orders.Buyer) { b.Name = "  A   " }, "nome inválido"},
		{"nome vazio", func(b *orders.Buyer) { b.Name = "" }, "nome inválido"},
		{"e-mail sem arroba", func(b *orders.Buyer) { b.Email = "ana.example.com" }, "e-mail inválido"},
		{"telefone curto", func(b *orders.Buyer) { b.Phone = "9999-8888" }, "telefone inválido"},
		{"telefone longo", func(b *orders.Buyer) { b.Phone = "+55 11 99999-8888" }, "telefone inválido"},
		{"cpf repetido", func(b *orders.Buyer) { b.CPF = "111.111.111-11" }, "cpf inválido"},
		{"cpf dígito errado", func(b *orders.Buyer) { b.CPF = "529.982.247-26" }, "cpf inválido"},
		{"cpf curto", func(b *orders.Buyer) { b.CPF = "529.982.247" }, "cpf inválido"},
	}
	for _, c := range cases {
		b := ok
		c.edit(&b)
		if got := validateBuyer(&b); got != c.want {
			t.Errorf("%s: validateBuyer = %q, quer %q", c.name, got, c.want)
		}
	}
}

func TestValidateAddressErrorStrings(t *testing.T) {
	ok := orders.Address{CEP: "04538-132", Street: "Av. Faria Lima", Number: "1000", District: "Itaim", City: "São Paulo", State: "sp"}
	cases := []struct {
		name string
		edit func(*orders.Address)
		want string
	}{
		{"válido", func(*orders.Address) {}, ""},
		{"cep curto", func(a *orders.Address) { a.CEP = "04538-13" }, "cep inválido"},
		{"cep vazio", func(a *orders.Address) { a.CEP = "" }, "cep inválido"},
		{"sem rua", func(a *orders.Address) { a.Street = "  " }, "endereço incompleto"},
		{"sem número", func(a *orders.Address) { a.Number = "" }, "endereço incompleto"},
		{"sem cidade", func(a *orders.Address) { a.City = "" }, "endereço incompleto"},
		{"uf com 1 letra", func(a *orders.Address) { a.State = "s" }, "uf inválida"},
		{"uf por extenso", func(a *orders.Address) { a.State = "São Paulo" }, "uf inválida"},
	}
	for _, c := range cases {
		a := ok
		c.edit(&a)
		if got := validateAddress(&a); got != c.want {
			t.Errorf("%s: validateAddress = %q, quer %q", c.name, got, c.want)
		}
	}
}

// TestOrderCreateClientErrorsMatchStorefront passa cada recusa pelo POST /api/orders de
// verdade: 400, corpo só com {"error": <string exata>}, nenhum pedido gravado, e a
// string é chave de ORDER_ERRORS no site.
func TestOrderCreateClientErrorsMatchStorefront(t *testing.T) {
	f := checkoutServer(t)
	keys := storefrontOrderErrorKeys(t)
	buyer := func(field, value string) func(map[string]interface{}) {
		return func(b map[string]interface{}) {
			m := map[string]string{"name": "Ana Souza", "email": "ana@example.com", "phone": "(11) 99999-8888", "cpf": "529.982.247-25"}
			m[field] = value
			b["buyer"] = m
		}
	}
	address := func(field, value string) func(map[string]interface{}) {
		return func(b map[string]interface{}) {
			m := map[string]string{"cep": "04538-132", "street": "Av. Faria Lima", "number": "1000", "district": "Itaim", "city": "São Paulo", "state": "sp"}
			m[field] = value
			b["address"] = m
		}
	}
	cases := []struct {
		name string
		edit func(map[string]interface{})
		want string
	}{
		{"nome", buyer("name", "Al"), "nome inválido"},
		{"e-mail", buyer("email", "ana@"), "e-mail inválido"},
		{"telefone", buyer("phone", "1234"), "telefone inválido"},
		{"cpf", buyer("cpf", "111.111.111-11"), "cpf inválido"},
		{"cep", address("cep", "123"), "cep inválido"},
		{"endereço", address("street", ""), "endereço incompleto"},
		{"uf", address("state", "S"), "uf inválida"},
		{"código sem login", func(b map[string]interface{}) { b["promoCode"] = "NATAL10" }, "cupom exige login"},
		{"cupom da conta sem login", func(b map[string]interface{}) { b["couponIds"] = []string{"cupom-1"} }, "cupom exige login"},
	}
	for _, c := range cases {
		body := validOrderBody(1, 25000)
		c.edit(body)
		rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
		if rec.Code != http.StatusBadRequest {
			t.Errorf("%s: status %d, quer 400 (corpo %s)", c.name, rec.Code, rec.Body.String())
			continue
		}
		var out map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Errorf("%s: corpo não é JSON: %s", c.name, rec.Body.String())
			continue
		}
		if len(out) != 1 || out["error"] != c.want {
			t.Errorf("%s: corpo %v, quer só {\"error\": %q}", c.name, out, c.want)
		}
		if !keys[c.want] {
			t.Errorf("%s: %q não está em ORDER_ERRORS (storefront/lib/checkout.ts): o cliente veria o texto genérico", c.name, c.want)
		}
	}
	all, _ := f.s.Checkout.Orders.List()
	if len(all) != 0 {
		t.Fatalf("recusa não pode gravar pedido: %+v", all)
	}
}

// Os dois códigos de falha do servidor também têm texto no site.
func TestOrderServerErrorCodesMatchStorefront(t *testing.T) {
	keys := storefrontOrderErrorKeys(t)
	for _, code := range []string{errCheckoutUnavailable, errInternal, "pagamento indisponível no momento"} {
		if !keys[code] {
			t.Errorf("%q não está em ORDER_ERRORS (storefront/lib/checkout.ts)", code)
		}
	}
}
