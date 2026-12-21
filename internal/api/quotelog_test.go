package api

import (
	"net/http"
	"regexp"
	"strings"
	"testing"

	"opdeals/internal/shipping"
)

var quoteLine = regexp.MustCompile(`(?m)^\[CHECKOUT\] cotação: (.*)$`)

// cepDigits pega CEP inteiro ou os 5 primeiros dígitos, com ou sem traço.
var cepDigits = regexp.MustCompile(`\d{5}`)

// G875 (lote 287): cada cotação dá exatamente 1 linha, sem CEP nem dígito de CEP.
func TestShippingQuoteLogsOneLineWithoutCEP(t *testing.T) {
	cases := append(quoteCases, quoteCase{
		name: "sem estoque", status: http.StatusConflict,
		body: map[string]any{"cep": "01310-100", "lines": []map[string]any{{"sku": "single|onepiece|nada|op16-999||", "qty": 1, "unitCents": 25000}}},
		log:  "cotação: uf=SP retirada=não erro=sem_estoque opções=-",
	})
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f := checkoutServer(t)
			if c.prep != nil {
				c.prep(f)
			}
			var code int
			out := captureStdout(t, func() {
				code = f.do(t, http.MethodPost, "/api/shipping/quote", c.body, storefrontHeaders()).Code
			})
			if code != c.status {
				t.Fatalf("status %d (quer %d)", code, c.status)
			}
			lines := quoteLine.FindAllString(out, -1)
			if len(lines) != 1 || lines[0] != "[CHECKOUT] "+c.log {
				t.Fatalf("linhas = %q\nquer   %q", lines, c.log)
			}
			if cepDigits.MatchString(lines[0]) {
				t.Fatalf("a linha tem dígitos de CEP: %q", lines[0])
			}
		})
	}
}

// Sem o token do site não é cotação do site: nada no log.
func TestShippingQuoteUnauthorizedLogsNothing(t *testing.T) {
	f := checkoutServer(t)
	out := captureStdout(t, func() {
		f.do(t, http.MethodPost, "/api/shipping/quote", quoteBody("01310-100", 1), nil)
	})
	if strings.Contains(out, "cotação:") {
		t.Fatalf("log = %q", out)
	}
}

// O cofre entra na linha como mais uma opção; a conta não.
func TestQuoteLogLineNamesVaultNotAccount(t *testing.T) {
	q := quoteLog{uf: "GO", pickup: "não", category: quoteOK, options: []shipping.Service{
		{ID: 2, Name: "SEDEX", Company: "Correios"}, shipping.Pickup(), shipping.Join(), shipping.Vault(),
	}}
	want := "cotação: uf=GO retirada=não erro=- opções=Correios SEDEX | Retirar em mãos | Juntar com outro pedido | Guardar no meu cofre"
	if got := q.line(); got != want {
		t.Fatalf("%q", got)
	}
}

func TestOptionNameDropsLongDigitsAndPipes(t *testing.T) {
	got := optionName(shipping.Service{ID: 9, Company: " Loggi ", Name: "Expresso | 74180-015  ou 74180015"})
	if got != "Loggi Expresso / … ou …" {
		t.Fatalf("%q", got)
	}
	if got := optionName(shipping.Service{ID: 9}); got != "?" {
		t.Fatalf("%q", got)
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
