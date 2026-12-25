package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"opdeals/internal/orders"
)

// G922, caso aceito pelo CEO: aviso sem assinatura, com o corpo acima do teto e o tipo
// e o número só no corpo. O corpo é ignorado, então o aviso não tem tipo: a resposta é
// 200 (antes da G922 era 401), e nada é gravado nem lido no Mercado Pago. Sem o teto,
// o corpo seria lido inteiro e o teste quebra.

// startMarker fica nos primeiros bytes do corpo: se o começo do corpo for para o log,
// o teste pega.
const startMarker = "inicio-do-corpo"

// unsignedBigBody é um aviso de pagamento com size bytes, com o tipo e o número só no
// corpo e o marcador logo no começo.
func unsignedBigBody(t *testing.T, size int) []byte {
	t.Helper()
	head := fmt.Sprintf(`{"m":%q,"type":"payment","action":"payment.updated","data":{"id":"7"},"pad":"`, startMarker)
	tail := `"}`
	n := size - len(head) - len(tail)
	if n < 0 {
		t.Fatalf("size %d pequeno demais", size)
	}
	b := []byte(head + strings.Repeat("x", n) + tail)
	if len(b) != size || !json.Valid(b) || !bytes.Contains(b[:40], []byte(startMarker)) {
		t.Fatalf("corpo montado errado (%d bytes)", len(b))
	}
	return b
}

// storeSnapshot junta tudo o que o aviso poderia gravar: pedidos, estoque e cupons.
func (f *checkoutFixture) storeSnapshot(t *testing.T) string {
	t.Helper()
	all, err := f.s.Checkout.Orders.List()
	if err != nil {
		t.Fatal(err)
	}
	stock, err := f.store.List()
	if err != nil {
		t.Fatal(err)
	}
	promos, err := f.s.Checkout.Promos.List()
	if err != nil {
		t.Fatal(err)
	}
	out, err := json.Marshal([]any{all, stock, promos})
	if err != nil {
		t.Fatal(err)
	}
	return string(out)
}

func TestMPWebhookUnsignedBigBodyOnlyInBody(t *testing.T) {
	cases := []struct {
		name       string
		size       int
		knownLen   bool   // false = sem Content-Length (corpo em partes)
		contentLen string // como sai no log
	}{
		{"1 byte acima do teto", mpWebhookMaxBody + 1, true, "65537"},
		{"1 MB", 1 << 20, true, "1048576"},
		{"1 MB sem Content-Length", 1 << 20, false, "-1"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f := checkoutServer(t)
			o := f.createOrder(t)
			// Se o aviso fosse aceito, este pagamento aprovado viraria pedido pago.
			f.gw.payments[7] = cardPayment(7, o.ID, "approved", "accredited", 1)
			before, gets, prefs := f.storeSnapshot(t), f.gw.gets, len(f.gw.prefs)

			raw := unsignedBigBody(t, c.size)
			var body io.Reader = bytes.NewReader(raw)
			if !c.knownLen {
				body = io.MultiReader(body) // esconde o tamanho: Content-Length -1
			}
			// Sem consulta e sem x-signature nem x-request-id.
			req := httptest.NewRequest(http.MethodPost, "/api/orders/mp-webhook", body)
			req.Header.Set("Content-Type", "application/json")
			rec := httptest.NewRecorder()
			log := logOf(t, func() { f.s.Handler().ServeHTTP(rec, req) })

			if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"ok":true`) {
				t.Errorf("resposta %d %q, quer 200 com ok", rec.Code, rec.Body.String())
			}
			if f.gw.gets != gets {
				t.Errorf("leu o Mercado Pago %d vez(es)", f.gw.gets-gets)
			}
			if len(f.gw.prefs) != prefs {
				t.Errorf("criou %d cobrança(s) no Mercado Pago", len(f.gw.prefs)-prefs)
			}
			if after := f.storeSnapshot(t); after != before {
				t.Errorf("o aviso gravou dados:\nantes  %s\ndepois %s", before, after)
			}
			if got := f.order(t, o.ID); got.Status != orders.StatusPending || got.MP.PaymentID != 0 || len(got.MP.Attempts) != 0 {
				t.Errorf("pedido mudou: %s %+v", got.Status, got.MP)
			}
			// O log é exatamente 1 linha, só com os tamanhos: nem o começo do corpo
			// (o mutante dos 40 primeiros bytes), nem pedaço nenhum dele.
			want := "[CHECKOUT] aviso do pagamento: corpo acima de 64 KB, ignorado (lidos 65536 bytes, Content-Length " + c.contentLen + ")\n"
			if log != want {
				t.Errorf("log = %q\nquer  %q", log, want)
			}
			for _, piece := range []string{startMarker, `{"m"`, `"type"`, `"data"`, "payment.updated", "xxxxxxxx"} {
				if strings.Contains(log, piece) {
					t.Errorf("pedaço do corpo no log (%q): %q", piece, log)
				}
			}
		})
	}
}
