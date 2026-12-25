package api

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"opdeals/internal/shipping"
)

// G940: a cotação de teste do QA chega com X-Collecta-Teste (o site repassa). A linha
// do frete ganha " teste" no fim; a cotação, o preço e a resposta não mudam.

func testCallHeaders(value string) map[string]string {
	h := storefrontHeaders()
	h[testCallHeader] = value
	return h
}

func TestTestCallMarkedInFreteLog(t *testing.T) {
	errs := map[string]error{
		"transportadora": fmt.Errorf("melhor envio: HTTP 500"),
		"cep_recusado":   fmt.Errorf("melhor envio: %w", shipping.ErrCEP),
	}
	for category, err := range errs {
		t.Run(category, func(t *testing.T) {
			f := checkoutServer(t)
			f.quoter.err = err
			var plain, marked string
			out := captureStdout(t, func() {
				plain = f.do(t, http.MethodPost, "/api/shipping/quote", quoteBody("74180-015", 1), storefrontHeaders()).Body.String()
				marked = f.do(t, http.MethodPost, "/api/shipping/quote", quoteBody("74180-015", 1), testCallHeaders("qa-segredo-1")).Body.String()
			})
			if plain != marked {
				t.Fatalf("a resposta mudou com o cabeçalho:\n%s\n%s", plain, marked)
			}
			if got := strings.Count(out, "[CHECKOUT] frete uf=GO: "+category+"\n"); got != 1 {
				t.Fatalf("cliente: %d linha(s) sem marca\n%s", got, out)
			}
			if got := strings.Count(out, "[CHECKOUT] frete uf=GO: "+category+" teste\n"); got != 1 {
				t.Fatalf("teste: %d linha(s) com a marca\n%s", got, out)
			}
			if strings.Contains(out, "qa-segredo-1") {
				t.Fatalf("o valor do cabeçalho foi ao log:\n%s", out)
			}
		})
	}
}

// Cabeçalho vazio ou só com espaço não marca. O pedido não usa a marca: ela é só da
// rota do frete.
func TestTestCallMarkOnlyWhenSentOnQuote(t *testing.T) {
	f := checkoutServer(t)
	f.quoter.err = fmt.Errorf("melhor envio: %w", shipping.ErrCEP)
	out := captureStdout(t, func() {
		f.do(t, http.MethodPost, "/api/shipping/quote", quoteBody("74180-015", 1), testCallHeaders(""))
		f.do(t, http.MethodPost, "/api/shipping/quote", quoteBody("74180-015", 1), testCallHeaders("   "))
		f.do(t, http.MethodPost, "/api/orders", validOrderBody(1, 25000), testCallHeaders("1"))
	})
	if strings.Contains(out, " teste") {
		t.Fatalf("marcou sem a cotação de teste:\n%s", out)
	}
	if got := strings.Count(out, "[CHECKOUT] frete uf="); got != 3 {
		t.Fatalf("%d linha(s) do frete\n%s", got, out)
	}
}

// Com a cotação certa, o cabeçalho não muda serviços nem preços.
func TestTestCallQuoteUnchanged(t *testing.T) {
	for _, c := range quoteCases {
		t.Run(c.name, func(t *testing.T) {
			f := checkoutServer(t)
			var plain, marked string
			_ = captureStdout(t, func() {
				a := f.do(t, http.MethodPost, "/api/shipping/quote", c.body, storefrontHeaders())
				b := f.do(t, http.MethodPost, "/api/shipping/quote", c.body, testCallHeaders("1"))
				if a.Code != b.Code {
					t.Errorf("status %d e %d", a.Code, b.Code)
				}
				plain, marked = a.Body.String(), b.Body.String()
			})
			if plain != marked {
				t.Fatalf("a resposta mudou com o cabeçalho:\n%s\n%s", plain, marked)
			}
		})
	}
}
