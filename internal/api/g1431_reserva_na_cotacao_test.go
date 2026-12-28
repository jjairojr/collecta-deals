package api

import (
	"context"
	"encoding/json"
	"net/http"
	"reflect"
	"strings"
	"testing"

	"opdeals/internal/orders"
	"opdeals/internal/shipping"
	"opdeals/internal/trades"
)

// countingQuoter conta as chamadas à transportadora.
type countingQuoter struct {
	next  shipping.Quoter
	calls int
}

func (q *countingQuoter) Quote(ctx context.Context, from, to string, products []shipping.Product) ([]shipping.Service, error) {
	q.calls++
	return q.next.Quote(ctx, from, to, products)
}

// g1431Server é o checkoutServer com os 3 Teach no mesmo preço, para a falta aparecer
// sem mudança de preço no meio.
func g1431Server(t *testing.T) *checkoutFixture {
	t.Helper()
	f := checkoutServer(t)
	if _, err := f.store.SetListings(map[string]trades.Listing{
		f.newer.ID: {AskBRL: 250, Listed: true},
		f.older.ID: {AskBRL: 250, Listed: true},
	}); err != nil {
		t.Fatal(err)
	}
	return f
}

// g1431Hold abre o Pix pendente de outro cliente, com qty Teach.
func g1431Hold(t *testing.T, f *checkoutFixture, qty int, cpf, email, userID string) orders.Order {
	t.Helper()
	body := validOrderBody(qty, 25000)
	body["buyer"] = map[string]string{"name": "Bia Lima", "email": email, "phone": "(11) 98888-7777", "cpf": cpf}
	if userID != "" {
		body["collectaUserId"] = userID
	}
	rec := f.do(t, http.MethodPost, "/api/orders", body, storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("pedido do outro: %d %s", rec.Code, rec.Body.String())
	}
	var out struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	o, err := f.s.Checkout.Orders.Get(out.ID)
	if err != nil {
		t.Fatal(err)
	}
	return o
}

const (
	g1431CPF   = "111.444.777-35"
	g1431Email = "bia@example.com"
)

func g1431Quote(t *testing.T, f *checkoutFixture, qty int, extra map[string]any) (int, quoteWithLines, string) {
	t.Helper()
	body := quoteBody("01310-100", qty)
	for k, v := range extra {
		body[k] = v
	}
	rec := f.do(t, http.MethodPost, "/api/shipping/quote", body, storefrontHeaders())
	var out quoteWithLines
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return rec.Code, out, rec.Body.String()
}

func wantAvailable(t *testing.T, code int, out quoteWithLines, raw string, available int) {
	t.Helper()
	if code != http.StatusOK || len(out.Lines) != 1 || out.Lines[0].SKU != teachSKU || out.Lines[0].Available != available {
		t.Fatalf("quer 200 com available %d: %d %s", available, code, raw)
	}
}

func wantNoLines(t *testing.T, code int, raw string) {
	t.Helper()
	if code != http.StatusOK || strings.Contains(raw, `"lines"`) {
		t.Fatalf("quer 200 sem lines: %d %s", code, raw)
	}
}

// 1. Outro cliente segura 2 dos 3 num Pix: a cotação de 3 diz que há 1. O frete segue
// cotado como antes, para o que veio no carrinho (G1277): o site corta e cota de novo.
func TestG1431QuoteCountsOthersReservation(t *testing.T) {
	clean := g1431Server(t)
	if code, _, raw := g1431Quote(t, clean, 3, nil); code != http.StatusOK {
		t.Fatalf("%d %s", code, raw)
	}
	asBefore := clean.quoter.products

	f := g1431Server(t)
	g1431Hold(t, f, 2, g1431CPF, g1431Email, "")
	code, out, raw := g1431Quote(t, f, 3, nil)
	wantAvailable(t, code, out, raw, 1)
	if !reflect.DeepEqual(f.quoter.products, asBefore) {
		t.Fatalf("frete cotado para %+v, quer %+v", f.quoter.products, asBefore)
	}
	if len(out.Services) != 4 || out.Services[0].PriceBRL != 12 {
		t.Fatalf("serviços: %s", raw)
	}
}

// 2. O pedido aberto do próprio navegador (ownOrderId) não conta contra a cotação.
func TestG1431QuoteOwnOrderIDNotCounted(t *testing.T) {
	f := g1431Server(t)
	mine := g1431Hold(t, f, 2, g1431CPF, g1431Email, "")
	code, _, raw := g1431Quote(t, f, 3, map[string]any{"ownOrderId": mine.ID})
	wantNoLines(t, code, raw)
}

// 3. A tentativa aberta da mesma conta também não conta.
func TestG1431QuoteOwnAccountNotCounted(t *testing.T) {
	f := g1431Server(t)
	g1431Hold(t, f, 2, g1431CPF, g1431Email, "u-bia")
	code, _, raw := g1431Quote(t, f, 3, map[string]any{"collectaUserId": "u-bia"})
	wantNoLines(t, code, raw)
	code, out, raw := g1431Quote(t, f, 3, map[string]any{"collectaUserId": "u-outra"})
	wantAvailable(t, code, out, raw, 1)
}

// 4. Número que não é o do pedido não tira nada: a reserva do outro segue descontada.
func TestG1431QuoteBadOwnOrderIDIgnored(t *testing.T) {
	f := g1431Server(t)
	other := g1431Hold(t, f, 2, g1431CPF, g1431Email, "")
	for _, id := range []string{other.ID + "0", other.ID[:15], strings.ToUpper(other.ID), " ", strings.Repeat("0", 16)} {
		code, out, raw := g1431Quote(t, f, 3, map[string]any{"ownOrderId": id})
		wantAvailable(t, code, out, raw, 1)
	}
}

// 5. O próprio pedido com cartão que ainda pode cobrar, ou com frete do cofre, segue
// contando: o pedido novo não o troca (mesma regra do replaces).
func TestG1431QuoteOwnCardOrVaultStillCounted(t *testing.T) {
	for name, mut := range map[string]func(*orders.Order){
		"cartão em análise": func(o *orders.Order) { o.MP.Status = "in_process" },
		"frete do cofre":    func(o *orders.Order) { o.VaultShip = &orders.VaultShip{Orders: []int{9}} },
	} {
		t.Run(name, func(t *testing.T) {
			f := g1431Server(t)
			mine := g1431Hold(t, f, 2, g1431CPF, g1431Email, "u-bia")
			if _, err := f.s.Checkout.Orders.Update(mine.ID, mut); err != nil {
				t.Fatal(err)
			}
			code, out, raw := g1431Quote(t, f, 3, map[string]any{"ownOrderId": mine.ID, "collectaUserId": "u-bia"})
			wantAvailable(t, code, out, raw, 1)
		})
	}
}

// 6. Tudo reservado por outros: 200 com available 0, no formato da falta do G1277.
func TestG1431QuoteAllReservedShowsZero(t *testing.T) {
	f := g1431Server(t)
	g1431Hold(t, f, 3, g1431CPF, g1431Email, "")
	code, out, raw := g1431Quote(t, f, 1, nil)
	wantAvailable(t, code, out, raw, 0)
}

// 7. A prévia do pedido já vê a reserva do outro: 409 out_of_stock antes de chamar a
// transportadora.
func TestG1431PreviewOutOfStockBeforeCarrier(t *testing.T) {
	f := g1431Server(t)
	g1431Hold(t, f, 2, g1431CPF, g1431Email, "")
	counting := &countingQuoter{next: f.s.Checkout.Quoter}
	f.s.Checkout.Quoter = counting
	rec := f.do(t, http.MethodPost, "/api/orders", validOrderBody(3, 25000), storefrontHeaders())
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), `"out_of_stock"`) || !strings.Contains(rec.Body.String(), `"available":1`) {
		t.Fatalf("quer 409 out_of_stock com 1: %d %s", rec.Code, rec.Body.String())
	}
	if counting.calls != 0 {
		t.Fatalf("transportadora chamada %d vez(es), quer 0", counting.calls)
	}
}

// 8. O mesmo CPF volta e pede tudo: a própria tentativa não conta na prévia, o pedido
// sai e o Pix antigo é trocado.
func TestG1431SameBuyerReplacesOwnPix(t *testing.T) {
	f := g1431Server(t)
	old := g1431Hold(t, f, 2, "529.982.247-25", "outro@example.com", "")
	rec := f.do(t, http.MethodPost, "/api/orders", validOrderBody(3, 25000), storefrontHeaders())
	if rec.Code != http.StatusOK {
		t.Fatalf("quer 200: %d %s", rec.Code, rec.Body.String())
	}
	got, err := f.s.Checkout.Orders.Get(old.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != orders.StatusCancelled || got.SupersededBy == 0 {
		t.Fatalf("Pix antigo: status %s, trocado por %d", got.Status, got.SupersededBy)
	}
}

// g1431OneLeft deixa só o lote de 1 unidade à venda: a última unidade.
func g1431OneLeft(t *testing.T) *checkoutFixture {
	t.Helper()
	f := g1431Server(t)
	if _, err := f.store.SetListings(map[string]trades.Listing{f.newer.ID: {AskBRL: 250, Listed: false}}); err != nil {
		t.Fatal(err)
	}
	if code, out, raw := g1431Quote(t, f, 1, nil); code != http.StatusOK || len(out.Lines) != 0 {
		t.Fatalf("sem reserva, a última unidade cota sem falta: %d %s", code, raw)
	}
	return f
}

// 10. CEO (25964): o visitante gera o Pix da última unidade e volta ao checkout para
// trocar o frete. Sem conta e sem ownOrderId, a cotação não sabe que o Pix é dele: a
// reserva conta contra ele e a resposta é 200 com available 0 (não 409, porque a linha
// continua no res.lines). O site da G1443 mostra isso como esgotado. Com o ownOrderId
// certo, a cotação passa. O pedido novo dele passa sempre, porque troca o Pix pelo CPF.
func TestG1431VisitorBackToOwnPixOnLastUnit(t *testing.T) {
	f := g1431OneLeft(t)
	mine := g1431Hold(t, f, 1, g1431CPF, g1431Email, "")

	code, out, raw := g1431Quote(t, f, 1, nil)
	wantAvailable(t, code, out, raw, 0)

	code, _, raw = g1431Quote(t, f, 1, map[string]any{"ownOrderId": mine.ID})
	wantNoLines(t, code, raw)

	again := g1431Hold(t, f, 1, g1431CPF, g1431Email, "")
	if again.ID == mine.ID {
		t.Fatal("o pedido novo devia trocar o Pix aberto, não repetir o mesmo")
	}
	if old, err := f.s.Checkout.Orders.Get(mine.ID); err != nil || old.Status != orders.StatusCancelled {
		t.Fatalf("o Pix antigo devia sair cancelado: %+v %v", old.Status, err)
	}
}

// 11. 200 ou 409: a unidade reservada por outro dá 200 com available 0, porque o item
// segue na vitrine. O 409 out_of_stock da cotação (orders.go:684) é só quando nenhuma
// linha está no índice da vitrine, como um item que saiu dela.
func TestG1431ReservedIs200GoneIs409(t *testing.T) {
	f := g1431OneLeft(t)
	g1431Hold(t, f, 1, "529.982.247-25", "ana@example.com", "")
	code, out, raw := g1431Quote(t, f, 1, nil)
	wantAvailable(t, code, out, raw, 0)

	if _, err := f.store.SetListings(map[string]trades.Listing{f.older.ID: {AskBRL: 250, Listed: false}}); err != nil {
		t.Fatal(err)
	}
	code, _, raw = g1431Quote(t, f, 1, nil)
	if code != http.StatusConflict || !strings.Contains(raw, `"out_of_stock"`) {
		t.Fatalf("item fora da vitrine: quer 409 out_of_stock, veio %d %s", code, raw)
	}
}
