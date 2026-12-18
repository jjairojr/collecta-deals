package api

import (
	"encoding/json"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"opdeals/internal/avaliacoes"
	"opdeals/internal/orders"
)

// Lote 257: avaliações pelo link /avaliar/[token]. Pedidos e nomes de mentira.

func avalServer(t *testing.T) *checkoutFixture {
	t.Helper()
	f := checkoutServer(t)
	f.s.Avaliacoes = avaliacoes.NewStore(filepath.Join(t.TempDir(), "avaliacoes.json"))
	return f
}

func avalHeaders(ip string) map[string]string {
	h := storefrontHeaders()
	h[draftBuyerIP] = ip
	return h
}

// setOrder muda o pedido no arquivo, como o painel faria.
func setOrder(t *testing.T, f *checkoutFixture, id string, mut func(*orders.Order)) {
	t.Helper()
	if _, err := f.s.Checkout.Orders.Update(id, mut); err != nil {
		t.Fatal(err)
	}
}

func delivered(o *orders.Order) {
	now := time.Now()
	o.Status, o.PaidAt, o.ShippedAt, o.DeliveredAt = orders.StatusDelivered, now, now, now
}

// avalOrderPage abre a página do pedido e devolve o reviewPath (e o reviewed).
func avalOrderPage(t *testing.T, f *checkoutFixture, id string) (string, bool, map[string]any) {
	t.Helper()
	rec := f.do(t, http.MethodGet, "/api/orders/"+id, nil, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("página do pedido: %d %s", rec.Code, rec.Body.String())
	}
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	path, _ := out["reviewPath"].(string)
	done, _ := out["reviewed"].(bool)
	return path, done, out
}

func tokenOf(t *testing.T, path string) string {
	t.Helper()
	tok, ok := strings.CutPrefix(path, "/avaliar/")
	if !ok || !avaliacoes.ValidToken(tok) {
		t.Fatalf("link fora do formato: %q", path)
	}
	return tok
}

func TestAvalEligibility(t *testing.T) {
	now := time.Date(2026, 12, 18, 20, 0, 0, 0, time.UTC)
	cases := []struct {
		name string
		o    orders.Order
		want bool
	}{
		{"entregue", orders.Order{Status: orders.StatusDelivered}, true},
		{"enviado há 7 dias", orders.Order{Status: orders.StatusShipped, ShippedAt: now.Add(-7 * 24 * time.Hour)}, true},
		{"enviado há 6 dias", orders.Order{Status: orders.StatusShipped, ShippedAt: now.Add(-6 * 24 * time.Hour)}, false},
		{"enviado sem data", orders.Order{Status: orders.StatusShipped}, false},
		{"pago", orders.Order{Status: orders.StatusPaid}, false},
		{"pendente", orders.Order{Status: orders.StatusPending, ExpiresAt: now.Add(time.Hour)}, false},
		{"vencido", orders.Order{Status: orders.StatusPending, ExpiresAt: now.Add(-time.Hour)}, false},
		{"cancelado", orders.Order{Status: orders.StatusCancelled}, false},
		{"reembolsado", orders.Order{Status: orders.StatusRefunded}, false},
		{"recusado", orders.Order{Status: orders.StatusFailed}, false},
		{"sem estoque", orders.Order{Status: orders.StatusOversold}, false},
	}
	for _, c := range cases {
		if got := avalEligible(c.o, now); got != c.want {
			t.Errorf("%s: %v, quer %v", c.name, got, c.want)
		}
	}
}

func TestAvalLinkOnOrderPage(t *testing.T) {
	f := avalServer(t)
	o := f.createOrder(t)
	if path, _, _ := avalOrderPage(t, f, o.ID); path != "" {
		t.Fatalf("pedido pendente não tem link: %q", path)
	}
	setOrder(t, f, o.ID, func(o *orders.Order) { o.Status, o.PaidAt = orders.StatusPaid, time.Now() })
	if path, _, _ := avalOrderPage(t, f, o.ID); path != "" {
		t.Fatalf("pedido pago não enviado não tem link: %q", path)
	}
	if all, _ := f.s.Avaliacoes.Reviewed(); len(all) != 0 {
		t.Fatal("nada é gravado antes de o pedido poder ser avaliado")
	}
	setOrder(t, f, o.ID, delivered)
	path, done, page := avalOrderPage(t, f, o.ID)
	tokenOf(t, path)
	if done {
		t.Fatal("ainda não avaliado")
	}
	if again, _, _ := avalOrderPage(t, f, o.ID); again != path {
		t.Fatalf("o link mudou entre duas aberturas: %q %q", path, again)
	}
	// O resto da página continua como antes.
	if page["status"] != "delivered" || page["firstName"] != "Ana" {
		t.Fatalf("página do pedido mudou: %v", page)
	}
	// Reembolsado depois: o link some.
	setOrder(t, f, o.ID, func(o *orders.Order) { o.Status = orders.StatusRefunded })
	if path, _, _ := avalOrderPage(t, f, o.ID); path != "" {
		t.Fatalf("reembolsado não tem link: %q", path)
	}
}

func TestAvalLinkOffWithoutStore(t *testing.T) {
	f := checkoutServer(t)
	o := f.createOrder(t)
	setOrder(t, f, o.ID, delivered)
	if path, _, page := avalOrderPage(t, f, o.ID); path != "" || page["reviewPath"] != nil {
		t.Fatalf("sem o arquivo de avaliações, nada de link: %v", page)
	}
	rec := f.do(t, http.MethodGet, "/api/storefront/avaliacoes", nil, nil)
	if rec.Code == http.StatusOK {
		t.Fatal("rotas de avaliação desligadas sem o arquivo")
	}
}

func TestAvalOpenAndSubmit(t *testing.T) {
	f := avalServer(t)
	o := f.createOrder(t)
	setOrder(t, f, o.ID, delivered)
	path, _, _ := avalOrderPage(t, f, o.ID)
	tok := tokenOf(t, path)

	rec := f.do(t, http.MethodGet, "/api/storefront/avaliar/"+tok, nil, avalHeaders("10.0.0.1"))
	if rec.Code != http.StatusOK {
		t.Fatalf("abrir: %d %s", rec.Code, rec.Body.String())
	}
	body := rec.Body.String()
	for _, private := range []string{"ana@example.com", "99999", "529.982", "Faria Lima", "04538", "Souza", o.ID} {
		if strings.Contains(body, private) {
			t.Fatalf("formulário com dado pessoal (%q): %s", private, body)
		}
	}
	var form avalForm
	if err := json.Unmarshal(rec.Body.Bytes(), &form); err != nil {
		t.Fatal(err)
	}
	if form.DisplayName != "Ana S." || form.City != "São Paulo-SP" || len(form.Items) != 1 || form.Items[0].Name == "" || form.Items[0].Line != 0 {
		t.Fatalf("formulário: %+v", form)
	}

	send := map[string]any{"nota": 2, "comentario": "Demorou, mas a carta veio certa.", "itens": []map[string]int{{"linha": 0, "nota": 5}}}
	rec = f.do(t, http.MethodPost, "/api/storefront/avaliar/"+tok, send, avalHeaders("10.0.0.1"))
	if rec.Code != http.StatusCreated {
		t.Fatalf("enviar: %d %s", rec.Code, rec.Body.String())
	}
	rec = f.do(t, http.MethodPost, "/api/storefront/avaliar/"+tok, send, avalHeaders("10.0.0.1"))
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "Você já avaliou este pedido") {
		t.Fatalf("segundo envio: %d %s", rec.Code, rec.Body.String())
	}
	rec = f.do(t, http.MethodGet, "/api/storefront/avaliar/"+tok, nil, avalHeaders("10.0.0.1"))
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "Você já avaliou este pedido") {
		t.Fatalf("abrir depois de avaliar: %d %s", rec.Code, rec.Body.String())
	}
	if path, done, _ := avalOrderPage(t, f, o.ID); path != "" || !done {
		t.Fatalf("depois de avaliar, a página diz reviewed e tira o link: %q %v", path, done)
	}

	// Público: a nota da loja e a do produto.
	rec = f.do(t, http.MethodGet, "/api/storefront/avaliacoes", nil, nil)
	var pub avalSummary
	_ = json.Unmarshal(rec.Body.Bytes(), &pub)
	if rec.Code != http.StatusOK || pub.Count != 1 || pub.Average != 2 || len(pub.Latest) != 1 || pub.Latest[0].DisplayName != "Ana S." {
		t.Fatalf("público: %d %s", rec.Code, rec.Body.String())
	}
	if strings.Contains(rec.Body.String(), o.ID) || strings.Contains(rec.Body.String(), tok) {
		t.Fatalf("público com pedido ou token: %s", rec.Body.String())
	}
	rec = f.do(t, http.MethodGet, "/api/storefront/avaliacoes/produto?sku="+teachSKU, nil, nil)
	var prod avalProduct
	_ = json.Unmarshal(rec.Body.Bytes(), &prod)
	if prod.Count != 1 || prod.Average != 5 {
		t.Fatalf("produto: %s", rec.Body.String())
	}
	rec = f.do(t, http.MethodGet, "/api/storefront/avaliacoes/produto?sku=single|onepiece|outra||", nil, nil)
	_ = json.Unmarshal(rec.Body.Bytes(), &prod)
	if prod.Count != 0 || len(prod.Latest) != 0 {
		t.Fatalf("produto sem avaliação: %s", rec.Body.String())
	}
}

func TestAvalEmptyPublic(t *testing.T) {
	f := avalServer(t)
	rec := f.do(t, http.MethodGet, "/api/storefront/avaliacoes", nil, nil)
	if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != `{"media":0,"total":0,"recentes":[]}` {
		t.Fatalf("sem avaliação: %d %s", rec.Code, rec.Body.String())
	}
}

func TestAvalWrongToken(t *testing.T) {
	f := avalServer(t)
	for _, tok := range []string{"nao-e-token", strings.Repeat("a", 32)} {
		for _, method := range []string{http.MethodGet, http.MethodPost} {
			rec := f.do(t, method, "/api/storefront/avaliar/"+tok, map[string]any{"nota": 5}, avalHeaders("10.0.0.2"))
			if rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), "token_invalido") {
				t.Fatalf("%s %q: %d %s", method, tok, rec.Code, rec.Body.String())
			}
		}
	}
	if all, _ := f.s.Avaliacoes.Reviewed(); len(all) != 0 {
		t.Fatal("token errado não grava nada")
	}
}

func TestAvalNeedsStorefrontToken(t *testing.T) {
	f := avalServer(t)
	rec := f.do(t, http.MethodGet, "/api/storefront/avaliar/"+strings.Repeat("a", 32), nil, nil)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("sem o token da vitrine: %d", rec.Code)
	}
}

func TestAvalNotDelivered(t *testing.T) {
	f := avalServer(t)
	o := f.createOrder(t)
	setOrder(t, f, o.ID, delivered)
	tok := tokenOf(t, func() string { p, _, _ := avalOrderPage(t, f, o.ID); return p }())
	// O painel volta o pedido para pago (marcou entregue por engano).
	setOrder(t, f, o.ID, func(o *orders.Order) {
		o.Status, o.DeliveredAt, o.ShippedAt = orders.StatusPaid, time.Time{}, time.Time{}
	})
	for _, method := range []string{http.MethodGet, http.MethodPost} {
		rec := f.do(t, method, "/api/storefront/avaliar/"+tok, map[string]any{"nota": 5}, avalHeaders("10.0.0.3"))
		if rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), "pedido_nao_entregue") {
			t.Fatalf("%s pedido não entregue: %d %s", method, rec.Code, rec.Body.String())
		}
	}
	if all, _ := f.s.Avaliacoes.Reviewed(); len(all) != 0 {
		t.Fatal("pedido não entregue não grava avaliação")
	}
}

func TestAvalBadBodies(t *testing.T) {
	f := avalServer(t)
	o := f.createOrder(t)
	setOrder(t, f, o.ID, delivered)
	p, _, _ := avalOrderPage(t, f, o.ID)
	tok := tokenOf(t, p)
	cases := []struct {
		body any
		code int
		want string
	}{
		{map[string]any{"comentario": strings.Repeat("a", 9000), "nota": 5}, http.StatusRequestEntityTooLarge, "corpo_grande"},
		{map[string]any{"nota": 0}, http.StatusBadRequest, "nota_invalida"},
		{map[string]any{"nota": 6}, http.StatusBadRequest, "nota_invalida"},
		{map[string]any{"nota": 5, "comentario": strings.Repeat("a", 1001)}, http.StatusBadRequest, "comentario_longo"},
		{map[string]any{"nota": 5, "comentario": "compre em https://golpe.test"}, http.StatusBadRequest, "comentario_com_link"},
		{map[string]any{"nota": 5, "itens": []map[string]int{{"linha": 3, "nota": 5}}}, http.StatusBadRequest, "item_invalido"},
	}
	for i, c := range cases {
		// IP diferente a cada caso, para o limite por IP não entrar no meio.
		rec := f.do(t, http.MethodPost, "/api/storefront/avaliar/"+tok, c.body, avalHeaders("10.1.0."+string(rune('1'+i))))
		if rec.Code != c.code || !strings.Contains(rec.Body.String(), c.want) {
			t.Fatalf("caso %d: %d %s", i, rec.Code, rec.Body.String())
		}
		if i == 4 {
			break // o limite por token (5) acaba aqui; o último caso vai em outro pedido
		}
	}
	if all, _ := f.s.Avaliacoes.Reviewed(); len(all) != 0 {
		t.Fatal("corpo ruim não grava nada")
	}
	// Já no limite por token: a próxima tentativa recebe 429.
	rec := f.do(t, http.MethodPost, "/api/storefront/avaliar/"+tok, map[string]any{"nota": 5}, avalHeaders("10.2.0.1"))
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("sexta tentativa no mesmo token: %d %s", rec.Code, rec.Body.String())
	}
	last := cases[len(cases)-1]
	f2 := avalServer(t)
	o2 := f2.createOrder(t)
	setOrder(t, f2, o2.ID, delivered)
	p2, _, _ := avalOrderPage(t, f2, o2.ID)
	rec = f2.do(t, http.MethodPost, "/api/storefront/avaliar/"+tokenOf(t, p2), last.body, avalHeaders("10.3.0.1"))
	if rec.Code != last.code || !strings.Contains(rec.Body.String(), last.want) {
		t.Fatalf("item inválido: %d %s", rec.Code, rec.Body.String())
	}
}

func TestAvalOpenLimitPerIP(t *testing.T) {
	f := avalServer(t)
	tok := strings.Repeat("b", 32)
	for i := 0; i < avalOpensPerIP; i++ {
		if rec := f.do(t, http.MethodGet, "/api/storefront/avaliar/"+tok, nil, avalHeaders("10.9.9.9")); rec.Code != http.StatusNotFound {
			t.Fatalf("tentativa %d: %d", i, rec.Code)
		}
	}
	if rec := f.do(t, http.MethodGet, "/api/storefront/avaliar/"+tok, nil, avalHeaders("10.9.9.9")); rec.Code != http.StatusTooManyRequests {
		t.Fatalf("passou do limite por IP: %d", rec.Code)
	}
	if rec := f.do(t, http.MethodGet, "/api/storefront/avaliar/"+tok, nil, avalHeaders("10.9.9.8")); rec.Code != http.StatusNotFound {
		t.Fatalf("outro IP segue livre: %d", rec.Code)
	}
}

func submitAval(t *testing.T, f *checkoutFixture, stars int) orders.Order {
	t.Helper()
	o := f.createOrder(t)
	setOrder(t, f, o.ID, delivered)
	p, _, _ := avalOrderPage(t, f, o.ID)
	rec := f.do(t, http.MethodPost, "/api/storefront/avaliar/"+tokenOf(t, p), map[string]any{"nota": stars}, avalHeaders("10.4.0.1"))
	if rec.Code != http.StatusCreated {
		t.Fatalf("enviar: %d %s", rec.Code, rec.Body.String())
	}
	return o
}

func TestAvalPanel(t *testing.T) {
	f := avalServer(t)
	o := submitAval(t, f, 2)

	// Sem o token de admin, nada.
	for _, path := range []string{"/api/avaliacoes", "/api/avaliacoes/pendentes"} {
		if rec := f.do(t, http.MethodGet, path, nil, nil); rec.Code != http.StatusUnauthorized {
			t.Fatalf("%s sem admin: %d", path, rec.Code)
		}
	}
	rec := f.do(t, http.MethodGet, "/api/avaliacoes/pendentes", nil, adminHeaders)
	if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != `{"lowUnseen":1}` {
		t.Fatalf("contador com nota 2 nova: %s", rec.Body.String())
	}
	rec = f.do(t, http.MethodGet, "/api/avaliacoes?stars=2", nil, adminHeaders)
	var list avalAdminList
	_ = json.Unmarshal(rec.Body.Bytes(), &list)
	if len(list.Reviews) != 1 || list.Reviews[0].OrderNumber != o.Number || list.Reviews[0].Seen || list.LowUnseen != 1 {
		t.Fatalf("lista: %s", rec.Body.String())
	}
	rec = f.do(t, http.MethodGet, "/api/avaliacoes?stars=5", nil, adminHeaders)
	_ = json.Unmarshal(rec.Body.Bytes(), &list)
	if len(list.Reviews) != 0 {
		t.Fatalf("filtro por nota: %s", rec.Body.String())
	}

	rec = f.do(t, http.MethodPost, "/api/avaliacoes/"+o.ID+"/ocultar", map[string]string{"reason": "nota baixa"}, adminHeaders)
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "motivo_invalido") {
		t.Fatalf("ocultar por nota baixa: %d %s", rec.Code, rec.Body.String())
	}
	rec = f.do(t, http.MethodPost, "/api/avaliacoes/"+o.ID+"/resposta", map[string]string{"text": "Obrigado, Ana. Vamos melhorar o prazo."}, adminHeaders)
	if rec.Code != http.StatusOK {
		t.Fatalf("responder: %d %s", rec.Code, rec.Body.String())
	}
	pub := f.do(t, http.MethodGet, "/api/storefront/avaliacoes", nil, nil).Body.String()
	if !strings.Contains(pub, "Vamos melhorar o prazo") {
		t.Fatalf("resposta pública: %s", pub)
	}
	rec = f.do(t, http.MethodPost, "/api/avaliacoes/"+o.ID+"/ocultar", map[string]string{"reason": "spam"}, adminHeaders)
	if rec.Code != http.StatusOK {
		t.Fatalf("ocultar: %d %s", rec.Code, rec.Body.String())
	}
	if pub := f.do(t, http.MethodGet, "/api/storefront/avaliacoes", nil, nil).Body.String(); !strings.Contains(pub, `"total":0`) {
		t.Fatalf("oculta saiu do público: %s", pub)
	}
	if rec := f.do(t, http.MethodPost, "/api/avaliacoes/"+o.ID+"/mostrar", nil, adminHeaders); rec.Code != http.StatusOK {
		t.Fatalf("mostrar: %d", rec.Code)
	}
	if rec := f.do(t, http.MethodPost, "/api/avaliacoes/nao-existe/ocultar", map[string]string{"reason": "spam"}, adminHeaders); rec.Code != http.StatusNotFound {
		t.Fatalf("pedido sem avaliação: %d", rec.Code)
	}
	if rec := f.do(t, http.MethodPost, "/api/avaliacoes/vistas", nil, adminHeaders); rec.Code != http.StatusOK {
		t.Fatalf("marcar vistas: %d", rec.Code)
	}
	rec = f.do(t, http.MethodGet, "/api/avaliacoes/pendentes", nil, adminHeaders)
	if strings.TrimSpace(rec.Body.String()) != `{"lowUnseen":0}` {
		t.Fatalf("contador depois de ver: %s", rec.Body.String())
	}
}

// A nota 4 não acende o contador.
func TestAvalHighStarsNoCounter(t *testing.T) {
	f := avalServer(t)
	submitAval(t, f, 4)
	if n, _ := f.s.Avaliacoes.LowUnseen(); n != 0 {
		t.Fatalf("nota 4 não conta: %d", n)
	}
}
