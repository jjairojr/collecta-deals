package api

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"opdeals/internal/shipping"
)

// Melhor Envio de mentira para o cache (lote 294): rows(n) dá as linhas da n-ésima
// cotação, a contar de 1.
func fakeMelhorEnvio(t *testing.T, rows func(n int32) []string) (*shipping.MelhorEnvio, *atomic.Int32) {
	t.Helper()
	var calls atomic.Int32
	me := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "[%s]", strings.Join(rows(calls.Add(1)), ","))
	}))
	t.Cleanup(me.Close)
	return shipping.NewMelhorEnvio(me.URL, "x", "qa@example.invalid"), &calls
}

const (
	mePAC      = `{"id":1,"name":"PAC","price":"21.90","delivery_time":7,"company":{"name":"Correios"}}`
	meSEDEX    = `{"id":2,"name":"SEDEX","price":"38.40","delivery_time":3,"company":{"name":"Correios"}}`
	meJadlog   = `{"id":3,"name":".Package","price":"27.50","delivery_time":5,"company":{"name":"Jadlog"}}`
	mePACFixo  = `{"id":1,"name":"PAC","error":"Transportadora não atende este trecho."}`
	meMiniFixo = `{"id":17,"name":"Mini Envios","error":"Dimensões do objeto ultrapassam o limite da transportadora."}`
	meSEDEXErr = `{"id":2,"name":"SEDEX","error":"Serviço indisponível no momento"}`
)

var guardProducts = []shipping.Product{{ID: "b", Width: 11, Height: 2, Length: 16, Weight: 0.3, InsuranceValue: 55.9, Quantity: 6}}

func guardAt(now *time.Time) *quoteGuard {
	g := newQuoteGuard(func(string, ...any) {})
	g.now = func() time.Time { return *now }
	return g
}

func serviceIDs(s []shipping.Service) []int {
	out := []int{}
	for _, x := range s {
		out = append(out, x.ID)
	}
	return out
}

// A sonda do QA: o SEDEX falha só na 1ª resposta do Melhor Envio. A 1ª cotação sai
// sem ele, a 2ª (1 min depois) pergunta de novo e já traz o SEDEX, e essa vai ao cache.
func TestQuoteTransientServiceErrorNotCached(t *testing.T) {
	me, calls := fakeMelhorEnvio(t, func(n int32) []string {
		if n == 1 {
			return []string{mePAC, meSEDEXErr}
		}
		return []string{mePAC, meSEDEX}
	})
	now := time.Date(2026, 12, 26, 10, 0, 0, 0, time.UTC)
	g := guardAt(&now)
	quote := func() []int {
		var s []shipping.Service
		var err error
		captureStdout(t, func() { s, err = g.quote(context.Background(), me, "74000000", "01310100", guardProducts) })
		if err != nil {
			t.Fatal(err)
		}
		return serviceIDs(s)
	}
	if got := quote(); !reflect.DeepEqual(got, []int{1}) || calls.Load() != 1 {
		t.Fatalf("1ª cotação: serviços %v, %d chamadas", got, calls.Load())
	}
	now = now.Add(time.Minute)
	if got := quote(); !reflect.DeepEqual(got, []int{1, 2}) || calls.Load() != 2 {
		t.Fatalf("2ª cotação, +1 min: serviços %v, %d chamadas (o SEDEX tinha que voltar)", got, calls.Load())
	}
	now = now.Add(time.Minute)
	if got := quote(); !reflect.DeepEqual(got, []int{1, 2}) || calls.Load() != 2 {
		t.Fatalf("3ª cotação, +2 min: serviços %v, %d chamadas (a lista completa tinha que vir do cache)", got, calls.Load())
	}
}

// Erro fixo misturado com erro passageiro: a lista não vai ao cache.
func TestQuoteFixedPlusTransientNotCached(t *testing.T) {
	me, calls := fakeMelhorEnvio(t, func(n int32) []string {
		if n == 1 {
			return []string{mePACFixo, meSEDEXErr, meJadlog}
		}
		return []string{mePACFixo, meSEDEX, meJadlog}
	})
	now := time.Date(2026, 12, 26, 10, 0, 0, 0, time.UTC)
	g := guardAt(&now)
	var second []shipping.Service
	captureStdout(t, func() {
		g.quote(context.Background(), me, "74000000", "01310100", guardProducts)
		second, _ = g.quote(context.Background(), me, "74000000", "01310100", guardProducts)
	})
	if calls.Load() != 2 || !reflect.DeepEqual(serviceIDs(second), []int{3, 2}) {
		t.Fatalf("2ª cotação: serviços %v, %d chamadas", serviceIDs(second), calls.Load())
	}
}

// Erro de motivo fixo (o trecho que o PAC não atende, a medida acima do limite do
// Mini Envios) continua no cache, e a resposta do site é idêntica, byte a byte, com
// e sem cache.
func TestQuoteFixedServiceErrorCached(t *testing.T) {
	rows := func(int32) []string { return []string{mePACFixo, meMiniFixo, meSEDEX, meJadlog} }
	plainME, _ := fakeMelhorEnvio(t, rows)
	plain := checkoutServer(t)
	plain.s.Checkout.Quoter = plainME
	code, want := plain.quote(t, quoteBody("74180-015", 1))
	if code != http.StatusOK || !strings.Contains(want, `"name":"SEDEX"`) || strings.Contains(want, `"name":"PAC"`) {
		t.Fatalf("sem cache: %d %s", code, want)
	}
	me, calls := fakeMelhorEnvio(t, rows)
	f, _, _, _ := quoteGuarded(t)
	f.s.Checkout.Quoter = me
	for i := 0; i < 3; i++ {
		if code, got := f.quote(t, quoteBody("74180-015", 1)); code != http.StatusOK || got != want {
			t.Fatalf("cotação %d com cache:\n%s\nsem cache:\n%s", i+1, got, want)
		}
	}
	if calls.Load() != 1 {
		t.Fatalf("erro fixo não foi ao cache: %d chamadas", calls.Load())
	}
}
