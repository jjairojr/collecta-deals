package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"opdeals/internal/orders"
)

// G916: nome, e-mail, rua, número, complemento, bairro e cidade aceitam até 200 letras
// ao criar o pedido, com um erro por campo. O pedido antigo com campo maior continua
// abrindo.

type textField struct {
	group, key, msg string
	// fill devolve o valor com n letras (o e-mail segue válido).
	fill func(n int, letter string) string
}

func plainFill(n int, letter string) string { return strings.Repeat(letter, n) }

var textFields = []textField{
	{"buyer", "name", "nome muito longo", plainFill},
	{"buyer", "email", "e-mail muito longo", func(n int, letter string) string {
		return strings.Repeat(letter, n-len("@ex.com")) + "@ex.com"
	}},
	{"address", "street", "rua muito longa", plainFill},
	{"address", "number", "número muito longo", plainFill},
	{"address", "complement", "complemento muito longo", plainFill},
	{"address", "district", "bairro muito longo", plainFill},
	{"address", "city", "cidade muito longa", plainFill},
}

// withField é o corpo do pedido com o campo trocado.
func withField(body map[string]interface{}, fd textField, v string) map[string]interface{} {
	group := body[fd.group].(map[string]string)
	copied := make(map[string]string, len(group)+1)
	for k, x := range group {
		copied[k] = x
	}
	copied[fd.key] = v
	body[fd.group] = copied
	return body
}

func errorOf(t *testing.T, body []byte) string {
	t.Helper()
	var out struct {
		Error string `json:"error"`
	}
	if err := json.Unmarshal(body, &out); err != nil {
		t.Fatalf("resposta %s: %v", body, err)
	}
	return out.Error
}

func TestOrderTextFieldsLimit(t *testing.T) {
	for _, fd := range textFields {
		t.Run(fd.key, func(t *testing.T) {
			// 201 letras: recusa com o erro do campo, sem criar pedido.
			f := checkoutServer(t)
			rec := f.do(t, http.MethodPost, "/api/orders", withField(validOrderBody(1, 25000), fd, fd.fill(201, "a")), storefrontHeaders())
			if rec.Code != http.StatusBadRequest || errorOf(t, rec.Body.Bytes()) != fd.msg {
				t.Fatalf("201 letras: %d %s", rec.Code, rec.Body)
			}
			if all, _ := f.s.Checkout.Orders.List(); len(all) != 0 {
				t.Fatalf("criou %d pedidos", len(all))
			}
			// 200 letras com acento (400 bytes): passa. Conta letra, não byte.
			g := checkoutServer(t)
			o := mustCreate(t, g, withField(validOrderBody(1, 25000), fd, fd.fill(200, "ã")))
			if fd.key == "street" && o.Address.Street != strings.Repeat("ã", 200) {
				t.Fatalf("rua gravada com %d letras", len([]rune(o.Address.Street)))
			}
		})
	}
}

// Conta depois da limpeza: espaços a mais no nome e em volta da rua não contam.
func TestOrderTextLimitAfterCleanup(t *testing.T) {
	f := checkoutServer(t)
	body := validOrderBody(1, 25000)
	body = withField(body, textFields[0], "Ana"+strings.Repeat(" ", 300)+"Souza")
	body = withField(body, textFields[2], strings.Repeat(" ", 50)+strings.Repeat("r", MaxTextLen)+strings.Repeat(" ", 50))
	o := mustCreate(t, f, body)
	if o.Buyer.Name != "Ana Souza" || len(o.Address.Street) != MaxTextLen {
		t.Fatalf("nome %q, rua %d", o.Buyer.Name, len(o.Address.Street))
	}
}

// O envio do cofre usa a mesma conferência.
func TestVaultShipTextLimit(t *testing.T) {
	f := vaultServer(t)
	a := f.buy(t, vaultLine(teachSKU, 1, 25000))
	body := validOrderBody(1, 0)
	delete(body, "lines")
	body["collectaUserId"] = vaultUser
	body["orders"] = []int{a.Number}
	body["paymentMethod"] = "pix"
	body["shipping"] = map[string]interface{}{"serviceID": 17, "priceBRL": 12}
	body = withField(body, textFields[6], strings.Repeat("c", MaxTextLen+1))
	rec := f.do(t, http.MethodPost, "/api/storefront/cofre/enviar", body, storefrontHeaders())
	if rec.Code != http.StatusBadRequest || errorOf(t, rec.Body.Bytes()) != "cidade muito longa" {
		t.Fatalf("cofre: %d %s", rec.Code, rec.Body)
	}
}

// O pedido gravado antes do limite, com campo maior, abre na página do pedido, na lista
// do painel e aceita mudança no painel.
func TestOldOrderWithLongFieldsStillOpens(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	long := strings.Repeat("x", 3*MaxTextLen)
	if _, err := f.s.Checkout.Orders.Update(o.ID, func(x *orders.Order) {
		x.Buyer.Name, x.Address.Street, x.Address.Complement, x.Address.City = long, long, long, long
	}); err != nil {
		t.Fatal(err)
	}
	if rec := f.do(t, http.MethodGet, "/api/orders/"+o.ID, nil, storefrontHeaders()); rec.Code != http.StatusOK {
		t.Fatalf("página do pedido: %d %s", rec.Code, rec.Body)
	}
	rec := f.do(t, http.MethodGet, "/api/orders", nil, adminHeaders)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), long) {
		t.Fatalf("lista do painel: %d", rec.Code)
	}
	if rec := f.do(t, http.MethodPatch, "/api/orders/"+o.ID, map[string]string{"notes": "conferido"}, adminHeaders); rec.Code != http.StatusOK {
		t.Fatalf("painel: %d %s", rec.Code, rec.Body)
	}
	if got, _ := f.s.Checkout.Orders.Get(o.ID); got.Address.Street != long {
		t.Fatalf("rua mudou para %d letras", len(got.Address.Street))
	}
}

// Um erro por vez, na ordem dos campos da tela: com os 7 longos, o servidor aponta o
// primeiro; corrigido esse, aponta o seguinte. O site casa o texto exato desta lista.
func TestOrderTextLimitOneErrorInScreenOrder(t *testing.T) {
	f := checkoutServer(t)
	body := validOrderBody(1, 25000)
	for _, fd := range textFields {
		body = withField(body, fd, fd.fill(201, "a"))
	}
	for i, fd := range textFields {
		rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
		if rec.Code != http.StatusBadRequest || errorOf(t, rec.Body.Bytes()) != fd.msg {
			t.Fatalf("passo %d (%s): %d %s", i, fd.key, rec.Code, rec.Body)
		}
		body = withField(body, fd, fd.fill(200, "a"))
	}
	if all, _ := f.s.Checkout.Orders.List(); len(all) != 0 {
		t.Fatalf("criou %d pedidos antes de corrigir tudo", len(all))
	}
	mustCreate(t, f, body)
}
