package mercadopago

import (
	"context"
	"errors"
	"net"
	"net/http"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// Nos testes a repetição (G1326) espera 1 ms, não 2 s.
func TestMain(m *testing.M) {
	readRetryWait = time.Millisecond
	os.Exit(m.Run())
}

const readID = 140000000001

// counted conta quantas vezes a chamada foi ao Mercado Pago.
func counted(s stub) (stub, *atomic.Int32) {
	var n atomic.Int32
	return func(r *http.Request) (*http.Response, error) {
		n.Add(1)
		return s(r)
	}, &n
}

// slow só responde quando o prazo de quem chama acaba.
var slow stub = func(r *http.Request) (*http.Response, error) {
	<-r.Context().Done()
	return nil, r.Context().Err()
}

// inSearch põe o pagamento na lista da busca.
func inSearch(body string) string {
	return `{"paging":{"total":1,"limit":50,"offset":0},"results":[` + body + `]}`
}

// badReply é uma resposta ruim do Mercado Pago (ACEITE-689, G1325): o erro que cada
// leitura devolve e quantas vezes ela foi lá.
type badReply struct {
	name   string
	mp     stub
	get    string // erro de GetPayment
	search string // erro de PaymentsByReference; "" = a busca lê o pagamento
	calls  int32
}

func badReplies(t *testing.T) []badReply {
	html := `<html><body>` + buyerText + `</body></html>`
	return []badReply{
		{"404", reply(404, `{"message":"`+buyerText+`"}`), "HTTP 404", "HTTP 404", 1},
		{"401", reply(401, `{"message":"`+buyerText+`"}`), "HTTP 401", "HTTP 401", 1},
		{"429 repete uma vez", reply(429, buyerText), "HTTP 429", "HTTP 429", 2},
		{"500 repete uma vez", reply(500, buyerText), "HTTP 500", "HTTP 500", 2},
		{"HTML com 200", reply(200, html), "resposta ilegível", "resposta ilegível", 1},
		{"HTML com 502 repete uma vez", reply(502, html), "HTTP 502", "HTTP 502", 2},
		{"corpo vazio", reply(200, ""), "resposta vazia", "vazia", 1},
		{"null", reply(200, "null"), "resposta vazia", "vazia", 1},
		{"id 0", reply(200, withValue(t, approvedPixBody, "id", 0)), "resposta sem o número do pagamento", "pagamento sem número", 1},
		{"id null", reply(200, withValue(t, approvedPixBody, "id", nil)), "resposta sem o número do pagamento", "pagamento sem número", 1},
		{"id texto", reply(200, withValue(t, approvedPixBody, "id", "140000000001")), "resposta ilegível no campo id", "resposta ilegível no campo id", 1},
		{"valor texto", reply(200, withValue(t, approvedPixBody, "transaction_amount", "125,50")), "resposta ilegível no campo transaction_amount", "", 1},
		{"rede caiu repete uma vez", networkDown, "falha de rede ou de leitura da resposta", "falha de rede ou de leitura da resposta", 2},
	}
}

// G1325: cada resposta ruim tem nome e o erro que ela dá na leitura do pagamento. Nenhum
// erro traz o corpo nem o endereço (vão para o log e para as notas do pedido).
func TestGetPaymentBadReplies(t *testing.T) {
	for _, tc := range badReplies(t) {
		t.Run(tc.name, func(t *testing.T) {
			mp, calls := counted(tc.mp)
			pay, err := clientWith(t, mp).GetPayment(context.Background(), readID)
			sameError(t, err, "mercadopago payment 140000000001: "+tc.get)
			if pay != (Payment{}) {
				t.Errorf("pagamento com erro: %+v", pay)
			}
			if got := calls.Load(); got != tc.calls {
				t.Errorf("foi %d vezes ao Mercado Pago, quero %d", got, tc.calls)
			}
		})
	}
}

func TestPaymentsByReferenceBadReplies(t *testing.T) {
	for _, tc := range badReplies(t) {
		t.Run(tc.name, func(t *testing.T) {
			mp := tc.mp
			if strings.HasPrefix(tc.name, "id ") || tc.name == "valor texto" {
				body := readBody(t, tc.mp)
				mp = reply(200, inSearch(body))
			}
			mp, calls := counted(mp)
			list, err := clientWith(t, mp).PaymentsByReference(context.Background(), "ord-abc")
			if got := calls.Load(); got != tc.calls {
				t.Errorf("foi %d vezes ao Mercado Pago, quero %d", got, tc.calls)
			}
			if tc.search == "" {
				// A busca não usa o valor: o campo torto não derruba a lista.
				if err != nil || len(list) != 1 || list[0].ID != readID || list[0].Status != "approved" {
					t.Fatalf("%+v %v", list, err)
				}
				return
			}
			if list != nil {
				t.Errorf("lista com erro: %+v", list)
			}
			want := "mercadopago busca: " + tc.search
			if tc.search == "vazia" {
				want = "mercadopago: resposta vazia"
			}
			sameError(t, err, want)
		})
	}
}

// readBody tira o corpo de uma resposta de teste.
func readBody(t *testing.T, s stub) string {
	t.Helper()
	resp, err := s(&http.Request{})
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var b strings.Builder
	buf := make([]byte, 4096)
	for {
		n, err := resp.Body.Read(buf)
		b.Write(buf[:n])
		if err != nil {
			break
		}
	}
	return b.String()
}

// A resposta lenta não repete: a espera não dobra.
func TestSlowReadIsNotRepeated(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Millisecond)
	defer cancel()
	mp, calls := counted(slow)
	_, err := clientWith(t, mp).GetPayment(ctx, readID)
	sameError(t, err, "mercadopago payment 140000000001: tempo esgotado")
	if calls.Load() != 1 {
		t.Errorf("leitura do pagamento foi %d vezes", calls.Load())
	}

	ctx, cancel = context.WithTimeout(context.Background(), 30*time.Millisecond)
	defer cancel()
	mp, calls = counted(slow)
	if _, err := clientWith(t, mp).PaymentsByReference(ctx, "ord-abc"); !errors.Is(err, context.DeadlineExceeded) || err.Error() != "mercadopago busca: context deadline exceeded" {
		t.Errorf("busca: %v", err)
	}
	if calls.Load() != 1 {
		t.Errorf("busca foi %d vezes", calls.Load())
	}
}

// O teto do cliente HTTP (10 s no ar) também é demora: não repete.
func TestClientTimeoutIsNotRepeated(t *testing.T) {
	mp, calls := counted(func(r *http.Request) (*http.Response, error) {
		<-r.Context().Done()
		return nil, r.Context().Err()
	})
	c := clientWith(t, mp)
	c.http.Timeout = 30 * time.Millisecond
	_, err := c.GetPayment(context.Background(), readID)
	sameError(t, err, "mercadopago payment 140000000001: tempo esgotado")
	if calls.Load() != 1 {
		t.Errorf("foi %d vezes", calls.Load())
	}
	// A conexão que estourou o tempo de leitura também é demora.
	mp, calls = counted(func(*http.Request) (*http.Response, error) {
		return nil, &net.OpError{Op: "read", Net: "tcp", Err: os.ErrDeadlineExceeded}
	})
	_, err = clientWith(t, mp).GetPayment(context.Background(), readID)
	sameError(t, err, "mercadopago payment 140000000001: tempo esgotado")
	if calls.Load() != 1 {
		t.Errorf("leitura estourada foi %d vezes", calls.Load())
	}
}

// G1326: 429 ou 5xx e depois a resposta boa: a leitura vale, numa só repetição.
func TestReadRetriesOnceThenReads(t *testing.T) {
	for _, first := range []stub{reply(429, buyerText), reply(503, buyerText), networkDown} {
		var n atomic.Int32
		mp := func(r *http.Request) (*http.Response, error) {
			if n.Add(1) == 1 {
				return first(r)
			}
			return reply(200, approvedPixBody)(r)
		}
		pay, err := clientWith(t, mp).GetPayment(context.Background(), readID)
		if err != nil {
			t.Fatal(err)
		}
		wantApprovedPix(t, pay)
		n.Store(0)
		mp2 := func(r *http.Request) (*http.Response, error) {
			if n.Add(1) == 1 {
				return first(r)
			}
			return reply(200, inSearch(approvedPixBody))(r)
		}
		list, err := clientWith(t, mp2).PaymentsByReference(context.Background(), "ord-abc")
		if err != nil || len(list) != 1 || n.Load() != 2 {
			t.Fatalf("busca: %+v %v, %d vezes", list, err, n.Load())
		}
	}
}

// Quando o prazo de quem chama não cabe a espera, não repete: devolve o erro na hora.
func TestReadDoesNotRetryPastTheDeadline(t *testing.T) {
	old := readRetryWait
	readRetryWait = time.Second
	t.Cleanup(func() { readRetryWait = old })
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	mp, calls := counted(reply(500, buyerText))
	start := time.Now()
	_, err := clientWith(t, mp).GetPayment(ctx, readID)
	sameError(t, err, "mercadopago payment 140000000001: HTTP 500")
	if calls.Load() != 1 || time.Since(start) > 150*time.Millisecond {
		t.Errorf("%d vezes em %v", calls.Load(), time.Since(start))
	}
}

// Cancelado durante a espera: sai na hora, sem a segunda chamada.
func TestReadStopsWhenCanceledDuringTheWait(t *testing.T) {
	old := readRetryWait
	readRetryWait = time.Second
	t.Cleanup(func() { readRetryWait = old })
	ctx, cancel := context.WithCancel(context.Background())
	mp, calls := counted(func(r *http.Request) (*http.Response, error) {
		time.AfterFunc(20*time.Millisecond, cancel)
		return reply(503, buyerText)(r)
	})
	start := time.Now()
	_, err := clientWith(t, mp).GetPayment(ctx, readID)
	sameError(t, err, "mercadopago payment 140000000001: HTTP 503")
	if calls.Load() != 1 || time.Since(start) > 500*time.Millisecond {
		t.Errorf("%d vezes em %v", calls.Load(), time.Since(start))
	}
}

// Criar o Pix e cobrar o cartão nunca repetem: a segunda chamada poderia cobrar de novo.
func TestCreateCallsAreNotRepeated(t *testing.T) {
	for _, code := range []int{429, 500, 503} {
		mp, calls := counted(reply(code, buyerText))
		c := clientWith(t, mp)
		if _, err := c.CreatePixPayment(context.Background(), pixInput()); err == nil {
			t.Errorf("pix %d: sem erro", code)
		}
		if _, err := c.CreateCardPayment(context.Background(), cardInput()); err == nil {
			t.Errorf("cartão %d: sem erro", code)
		}
		if calls.Load() != 2 {
			t.Errorf("%d: %d chamadas para 1 Pix e 1 cartão", code, calls.Load())
		}
	}
}

// G1327: a resposta de outro número não é deste pagamento.
func TestGetPaymentFromAnotherNumber(t *testing.T) {
	pay, err := readWith(t, withValue(t, approvedPixBody, "id", 140000000002))
	sameError(t, err, "mercadopago payment 140000000001: resposta de outro pagamento")
	if pay != (Payment{}) {
		t.Errorf("%+v", pay)
	}
}

// A busca manda o filtro, a ordem e o limite na consulta, com o token no cabeçalho.
func TestPaymentsByReferenceRequest(t *testing.T) {
	var got *http.Request
	c := clientWith(t, func(r *http.Request) (*http.Response, error) {
		got = r
		return reply(200, inSearch(approvedPixBody))(r)
	})
	if _, err := c.PaymentsByReference(context.Background(), "ord-abc"); err != nil {
		t.Fatal(err)
	}
	q := got.URL.Query()
	for k, v := range map[string]string{"external_reference": "ord-abc", "sort": "date_created", "criteria": "desc", "limit": "50", "offset": "0"} {
		if q.Get(k) != v {
			t.Errorf("%s = %q, quero %q", k, q.Get(k), v)
		}
	}
	if got.URL.Host != "api.mercadopago.com" || got.Header.Get("Authorization") != "Bearer TEST-token" || got.Header.Get("Accept") != "application/json" {
		t.Errorf("%s, %v", got.URL.Host, got.Header)
	}
}

// Os campos que a biblioteca lia com tipo fixo não derrubam mais a busca, o Pix nem o
// cartão (G1325).
func TestTypeSwapsDoNotBreakSearchPixOrCard(t *testing.T) {
	pending := withValue(t, approvedPixBody, "status", "pending")
	pending = withValue(t, pending, "external_reference", "abc123")
	pending = withValue(t, pending, "transaction_amount", 96.37)
	for _, swap := range typeSwaps {
		t.Run(swap.path, func(t *testing.T) {
			list, err := clientWith(t, reply(200, inSearch(withValue(t, approvedPixBody, swap.path, swap.value)))).PaymentsByReference(context.Background(), "ord-abc")
			if err != nil || len(list) != 1 || list[0].ID != readID || list[0].Status != "approved" || list[0].CreatedAt.IsZero() {
				t.Errorf("busca: %+v %v", list, err)
			}
			body := withValue(t, pending, swap.path, swap.value)
			pix, err := pixClient(t, http.StatusCreated, body, nil).CreatePixPayment(context.Background(), pixInput())
			if err != nil || pix.ID != readID || pix.Code != "000201PIX" || pix.QRBase64 != "aW1n" {
				t.Errorf("pix: %+v %v", pix, err)
			}
			card, err := pixClient(t, http.StatusCreated, withValue(t, approvedPixBody, swap.path, swap.value), nil).CreateCardPayment(context.Background(), cardInput())
			if err != nil || card.ID != readID || card.Status != "approved" || card.SiteKey != "ord-abc-pix-1" {
				t.Errorf("cartão: %+v %v", card, err)
			}
		})
	}
}

// Campo usado com outro tipo continua erro e diz o campo, sem o valor.
func TestCreateNamesTheBrokenFieldOnly(t *testing.T) {
	pending := withValue(t, approvedPixBody, "status", "pending")
	pending = withValue(t, pending, "external_reference", "abc123")
	pending = withValue(t, pending, "transaction_amount", 96.37)
	for path, value := range map[string]any{
		"id":                 "140000000001",
		"status":             1,
		"transaction_amount": "96,37",
		"point_of_interaction.transaction_data.qr_code": 1,
	} {
		_, err := pixClient(t, http.StatusCreated, withValue(t, pending, path, value), nil).CreatePixPayment(context.Background(), pixInput())
		sameError(t, err, "mercadopago pix: resposta ilegível no campo "+path)
	}
	for path, value := range map[string]any{
		"id":                                  "140000000001",
		"three_ds_info":                       "https://acs.test",
		"three_ds_info.external_resource_url": 1,
	} {
		body := withValue(t, approvedPixBody, "three_ds_info", map[string]any{"creq": "C"})
		_, err := pixClient(t, http.StatusCreated, withValue(t, body, path, value), nil).CreateCardPayment(context.Background(), cardInput())
		sameError(t, err, "mercadopago pagamento: resposta ilegível no campo "+path)
	}
	for _, html := range []string{`<html>` + buyerText} {
		_, err := pixClient(t, http.StatusCreated, html, nil).CreatePixPayment(context.Background(), pixInput())
		sameError(t, err, "mercadopago pix: resposta ilegível")
		_, err = pixClient(t, http.StatusCreated, html, nil).CreateCardPayment(context.Background(), cardInput())
		sameError(t, err, "mercadopago pagamento: resposta ilegível")
	}
}

// Pagamento de outra referência com campo torto não derruba a busca deste pedido.
func TestSearchSkipsBrokenPaymentOfAnotherOrder(t *testing.T) {
	other := withValue(t, withValue(t, approvedPixBody, "external_reference", "de-outro"), "id", "140000000009")
	body := `{"results":[` + other + `,` + approvedPixBody + `]}`
	list, err := clientWith(t, reply(200, body)).PaymentsByReference(context.Background(), "ord-abc")
	if err != nil || len(list) != 1 || list[0].ID != readID {
		t.Fatalf("%+v %v", list, err)
	}
}
