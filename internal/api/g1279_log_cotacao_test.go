package api

import (
	"errors"
	"net/http"
	"regexp"
	"strings"
	"testing"

	"opdeals/internal/shipping"
)

// G1279: cada cotação deixa 1 linha no log com a UF, quantos fretes de transportadora
// vieram e quanto levou. Sem CEP; " teste" no fim na chamada do QA (G940).
func TestShippingQuoteLogsOneLine(t *testing.T) {
	line := regexp.MustCompile(`(?m)^\[CHECKOUT\] cotação uf=(\S+): (\d+) serviços em \d+ ms( teste)?$`)
	for _, tc := range []struct {
		name, cep, uf, n string
		prep             func(*checkoutFixture)
		test             bool
	}{
		{name: "SP", cep: "01310-100", uf: "SP", n: "2"},
		{name: "Goiânia com PAC", cep: "74180-015", uf: "GO", n: "3", prep: withPAC},
		{name: "transportadora fora", cep: "69005-000", uf: "AM", n: "0", prep: func(f *checkoutFixture) { f.quoter.err = errors.New("melhor envio: timeout 69005000") }},
		{name: "sem entrega", cep: "69900-000", uf: "AC", n: "0", prep: func(f *checkoutFixture) { f.quoter.list = []shipping.Service{} }},
		{name: "retirada sem CEP", cep: "", uf: "-", n: "0"},
		{name: "chamada de teste", cep: "01310-100", uf: "SP", n: "2", test: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := checkoutServer(t)
			if tc.prep != nil {
				tc.prep(f)
			}
			headers := storefrontHeaders()
			if tc.test {
				headers[testCallHeader] = "1"
			}
			out := captureStdout(t, func() {
				if rec := f.do(t, http.MethodPost, "/api/shipping/quote", quoteBody(tc.cep, 1), headers); rec.Code != http.StatusOK {
					t.Errorf("%d %s", rec.Code, rec.Body.String())
				}
			})
			got := line.FindAllStringSubmatch(out, -1)
			if len(got) != 1 || got[0][1] != tc.uf || got[0][2] != tc.n || (got[0][3] != "") != tc.test {
				t.Fatalf("quer 1 linha uf=%s com %s serviços (teste=%v):\n%s", tc.uf, tc.n, tc.test, out)
			}
			for _, l := range strings.Split(out, "\n") {
				if cepInLog.MatchString(l) {
					t.Fatalf("linha do log com CEP: %q", l)
				}
			}
			checkNoPrivate(t, out)
		})
	}
}

// O pedido não ganha a linha da cotação: ele já tem a dos passos (G809).
func TestOrderDoesNotLogQuoteLine(t *testing.T) {
	f := checkoutServer(t)
	out := captureStdout(t, func() {
		f.do(t, http.MethodPost, "/api/orders", validOrderBody(1, 25000), storefrontHeaders())
	})
	if strings.Contains(out, "cotação uf=") {
		t.Fatalf("pedido com linha de cotação:\n%s", out)
	}
}
