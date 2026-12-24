package api

import (
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"testing"

	"opdeals/internal/shipping"
)

// cepInLog pega CEP com 8 dígitos seguidos ou com hífen.
var cepInLog = regexp.MustCompile(`\d{8}|\d{5}-\d{3}`)

// G878: quando a transportadora falha, nenhuma linha do log de checkout tem CEP, nem
// quando o texto do erro da transportadora repete o CEP.
func TestCarrierFailureLogHasNoCEP(t *testing.T) {
	errs := map[string]error{
		"transportadora": fmt.Errorf("melhor envio: HTTP 422: %s", `{"message":"postal_code 74180-015 74180015 inválido","to":{"postal_code":"74180015"}}`),
		"cep_recusado":   fmt.Errorf("melhor envio: %w", shipping.ErrCEP),
	}
	for category, err := range errs {
		t.Run(category, func(t *testing.T) {
			f := checkoutServer(t)
			f.quoter.err = err
			out := captureStdout(t, func() {
				f.do(t, http.MethodPost, "/api/shipping/quote", quoteBody("74180-015", 1), storefrontHeaders())
				f.do(t, http.MethodPost, "/api/orders", validOrderBody(1, 25000), storefrontHeaders())
			})
			if got := strings.Count(out, "[CHECKOUT] frete uf=GO: "+category+"\n"); got != 1 {
				t.Fatalf("cotação: %d linha(s) com uf=GO e %s\n%s", got, category, out)
			}
			if got := strings.Count(out, "[CHECKOUT] frete uf=SP: "+category+"\n"); got != 1 {
				t.Fatalf("pedido: %d linha(s) com uf=SP e %s\n%s", got, category, out)
			}
			for _, line := range strings.Split(out, "\n") {
				if cepInLog.MatchString(line) {
					t.Fatalf("linha do log com CEP: %q", line)
				}
			}
			checkNoPrivate(t, out)
		})
	}
}

func TestCarrierErrCategory(t *testing.T) {
	if got := carrierErrCategory(fmt.Errorf("x: %w", shipping.ErrCEP)); got != "cep_recusado" {
		t.Fatal(got)
	}
	if got := carrierErrCategory(errors.New("melhor envio: timeout")); got != "transportadora" {
		t.Fatal(got)
	}
}

func TestUFFromCEP(t *testing.T) {
	for cep, want := range map[string]string{
		"":         "-",
		"7418001":  "-",
		"00999999": "invalido",
		"01000000": "SP",
		"19999999": "SP",
		"20000000": "RJ",
		"70000000": "DF",
		"72800000": "GO",
		"73000000": "DF",
		"73700000": "GO",
		"74180015": "GO",
		"76799999": "GO",
		"76800000": "RO",
		"69005000": "AM",
		"69300000": "RR",
		"69900000": "AC",
		"78900000": "desconhecida",
		"99999999": "RS",
	} {
		if got := ufFromCEP(cep); got != want {
			t.Errorf("%q: %q, quer %q", cep, got, want)
		}
	}
}
