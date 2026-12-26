package api

import (
	"bytes"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"

	"opdeals/internal/logx"
	"opdeals/internal/trades"
)

// G1188: quando a leitura do estoque falha na cotação do frete, o servidor responde
// 500 erro_interno em JSON, sem o texto do erro no corpo, e grava o erro no log do
// checkout, como já faz o pedido (orders.go, internalOrderError).
func TestShippingQuoteStockReadErrorIsLoggedJSON(t *testing.T) {
	f := checkoutServer(t)
	f.s.games["onepiece"].Trades = trades.NewStore(corruptFile(t, "trades.json"), logx.New(io.Discard))

	// logCheckout escreve na saída padrão.
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	stdout := os.Stdout
	os.Stdout = w
	var logs bytes.Buffer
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

	rec := f.do(t, http.MethodPost, "/api/shipping/quote", quoteBody("01310-100", 1), storefrontHeaders())
	restore()

	wantOrderError(t, rec, http.StatusInternalServerError, "erro_interno", "invalid character")
	got := logs.String()
	if !strings.Contains(got, "[CHECKOUT] cotar frete, estoque: ") || !strings.Contains(got, "invalid character") {
		t.Fatalf("log do checkout sem o erro do estoque: %q", got)
	}
	if f.quoter.products != nil {
		t.Fatalf("cotou o frete sem estoque: %+v", f.quoter.products)
	}
}
