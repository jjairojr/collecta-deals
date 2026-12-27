package api

import (
	"bytes"
	"fmt"
	"log"
	"net/http"
	"strings"
	"testing"
	"time"
)

// G1027: de onde vem o IP da conta por IP. Só IPs de documentação (RFC 5737 e 3849).
func TestDraftIPFrom(t *testing.T) {
	cases := []struct {
		name, header, remote string
		want, from           string
	}{
		{"vazio", "", "192.0.2.4:5555", "192.0.2.4", ipFromCaller},
		{"só espaços", "   ", "192.0.2.4:5555", "192.0.2.4", ipFromCaller},
		{"inválido", "não é ip", "192.0.2.4:5555", "192.0.2.4", ipFromCaller},
		{"IPv4", "203.0.113.7", "192.0.2.4:5555", "203.0.113.7", ipFromBuyer},
		{"IPv4 com espaços", " 203.0.113.7 ", "192.0.2.4:5555", "203.0.113.7", ipFromBuyer},
		{"IPv4 com porta", "203.0.113.7:443", "192.0.2.4:5555", "192.0.2.4", ipFromCaller},
		{"IPv4 com zero à esquerda", "203.0.113.07", "192.0.2.4:5555", "192.0.2.4", ipFromCaller},
		{"lista do x-forwarded-for", "203.0.113.7, 198.51.100.1", "192.0.2.4:5555", "192.0.2.4", ipFromCaller},
		{"IPv6", "2001:db8::1", "192.0.2.4:5555", "2001:db8::1", ipFromBuyer},
		// A mesma conta, escrito de outro jeito.
		{"IPv6 por extenso e maiúsculo", "2001:DB8:0:0:0:0:0:1", "192.0.2.4:5555", "2001:db8::1", ipFromBuyer},
		{"IPv4 dentro de IPv6", "::ffff:203.0.113.7", "192.0.2.4:5555", "203.0.113.7", ipFromBuyer},
		// O código não aceita zona, colchetes nem porta no IPv6: cai no de quem chama.
		{"IPv6 com zona", "fe80::1%eth0", "192.0.2.4:5555", "192.0.2.4", ipFromCaller},
		{"IPv6 com colchetes", "[2001:db8::1]", "192.0.2.4:5555", "192.0.2.4", ipFromCaller},
		{"IPv6 com porta", "[2001:db8::1]:443", "192.0.2.4:5555", "192.0.2.4", ipFromCaller},
		// O de quem chama, nos formatos que o Go dá.
		{"quem chama em IPv6", "", "[2001:db8::9]:5555", "2001:db8::9", ipFromCaller},
		{"quem chama sem porta", "", "192.0.2.4", "192.0.2.4", ipFromCaller},
	}
	for _, c := range cases {
		r, _ := http.NewRequest(http.MethodPost, "/", nil)
		r.RemoteAddr = c.remote
		if c.header != "" {
			r.Header.Set(draftBuyerIP, c.header)
		}
		ip, from := draftIPFrom(r)
		if ip != c.want || from != c.from {
			t.Errorf("%s: deu %q de %s, queria %q de %s", c.name, ip, from, c.want, c.from)
		}
		if got := draftIP(r); got != c.want {
			t.Errorf("%s: draftIP deu %q, queria %q", c.name, got, c.want)
		}
	}
}

// Os números do limite são trava do Jairo. Este teste falha se alguém mexer neles.
func TestIPLimitNumbersStay(t *testing.T) {
	if draftWindow != 10*time.Minute || avalWindow != 10*time.Minute {
		t.Fatalf("janela: %v e %v", draftWindow, avalWindow)
	}
	if draftSavesPerIP != 10 || draftRedeemsPerIP != 20 {
		t.Fatalf("rascunho: %d gravações e %d trocas", draftSavesPerIP, draftRedeemsPerIP)
	}
	if avalOpensPerIP != 60 || avalSendsPerIP != 10 || avalSendsPerToken != 5 {
		t.Fatalf("avaliação: %d, %d e %d", avalOpensPerIP, avalSendsPerIP, avalSendsPerToken)
	}
}

// No 429, uma linha com a rota e a origem do IP, e nada mais. Antes do limite, nenhuma.
func TestIPLimitLogsRouteAndOrigin(t *testing.T) {
	f := avalServer(t)
	withClock(f)
	var logs bytes.Buffer
	prev := log.Writer()
	log.SetOutput(&logs)
	defer log.SetOutput(prev)

	const buyer = "203.0.113.77"
	lines := func() []string {
		var out []string
		for _, l := range strings.Split(logs.String(), "\n") {
			if strings.Contains(l, "429 do limite") {
				out = append(out, l[strings.Index(l, "429 do limite"):])
			}
		}
		return out
	}
	expect := func(step string, want ...string) {
		t.Helper()
		if got := lines(); fmt.Sprint(got) != fmt.Sprint(want) {
			t.Fatalf("%s: linhas %q, queria %q", step, got, want)
		}
	}

	// Rascunho, com o IP do comprador.
	var code string
	for i := 0; i < draftSavesPerIP; i++ {
		rec, c := f.saveDraft(t, buyer, sampleDraft())
		if rec.Code != http.StatusCreated {
			t.Fatalf("gravação %d: %d", i+1, rec.Code)
		}
		code = c
	}
	expect("antes do limite")
	if rec, _ := f.saveDraft(t, buyer, sampleDraft()); rec.Code != http.StatusTooManyRequests || !strings.Contains(rec.Body.String(), "muitos_rascunhos") {
		t.Fatalf("11ª gravação: %d %s", rec.Code, rec.Body)
	}
	rascunho := "429 do limite: rota=rascunho ip_de=X-Buyer-IP"
	expect("rascunho", rascunho)

	// Troca, sem o cabeçalho: a conta cai no de quem chama.
	for i := 0; i < draftRedeemsPerIP; i++ {
		f.redeemDraft(t, "", "x")
	}
	expect("troca antes do limite", rascunho)
	if rec := f.redeemDraft(t, "", code); rec.Code != http.StatusTooManyRequests || !strings.Contains(rec.Body.String(), "muitas_tentativas") {
		t.Fatalf("21ª troca: %d %s", rec.Code, rec.Body)
	}
	troca := "429 do limite: rota=troca ip_de=RemoteAddr"
	expect("troca", rascunho, troca)

	// Abrir a avaliação, com o IP do comprador.
	tok := strings.Repeat("c", 32)
	for i := 0; i < avalOpensPerIP; i++ {
		f.do(t, http.MethodGet, "/api/storefront/avaliar/"+tok, nil, avalHeaders(buyer))
	}
	expect("abrir antes do limite", rascunho, troca)
	if rec := f.do(t, http.MethodGet, "/api/storefront/avaliar/"+tok, nil, avalHeaders(buyer)); rec.Code != http.StatusTooManyRequests {
		t.Fatalf("61ª abertura: %d", rec.Code)
	}
	abrir := "429 do limite: rota=avaliacao ip_de=X-Buyer-IP"
	expect("abrir", rascunho, troca, abrir)

	// Enviar a avaliação, sem o cabeçalho; um token novo a cada vez, para bater no limite do IP.
	for i := 0; i < avalSendsPerIP; i++ {
		f.do(t, http.MethodPost, "/api/storefront/avaliar/"+fmt.Sprintf("%032d", i), map[string]any{"stars": 5}, avalHeaders(""))
	}
	expect("enviar antes do limite", rascunho, troca, abrir)
	if rec := f.do(t, http.MethodPost, "/api/storefront/avaliar/"+tok, map[string]any{"stars": 5}, avalHeaders("")); rec.Code != http.StatusTooManyRequests {
		t.Fatalf("11º envio: %d", rec.Code)
	}
	enviar := "429 do limite: rota=avaliacao ip_de=RemoteAddr"
	expect("enviar", rascunho, troca, abrir, enviar)

	// Nem o IP, nem o código, nem os tokens, nem o corpo.
	for _, secret := range []string{buyer, "192.0.2.1", code, tok, testStorefrontToken, "Ana Souza", "ana@example.com", "stars"} {
		if secret != "" && strings.Contains(logs.String(), secret) {
			t.Fatalf("log tem %q:\n%s", secret, logs.String())
		}
	}
}
