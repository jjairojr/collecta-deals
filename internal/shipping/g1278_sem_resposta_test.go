package shipping

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// G1278: a Melhor Envio não responde (shipping.go, m.http.Do). O Quote devolve erro
// "melhor envio: ..." que não é ErrCEP, e a cotação liga carriersFailed.
func TestQuoteNoAnswerIsCarrierFailure(t *testing.T) {
	if got := NewMelhorEnvio("http://x", "t", "loja@example.com").http.Timeout; got != 20*time.Second {
		t.Fatalf("timeout da cotação = %v, quer 20s", got)
	}
	release := make(chan struct{})
	hang := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-r.Context().Done():
		case <-release:
		}
	}))
	defer hang.Close()
	defer close(release)
	closed := httptest.NewServer(http.NotFoundHandler())
	closedURL := closed.URL
	closed.Close()

	for name, base := range map[string]string{"demora além do limite": hang.URL, "servidor fora": closedURL} {
		t.Run(name, func(t *testing.T) {
			me := NewMelhorEnvio(base, "t", "loja@example.com")
			me.http.Timeout = 100 * time.Millisecond
			got, err := me.Quote(context.Background(), "74000000", "01310100", nil)
			if err == nil || got != nil {
				t.Fatalf("quer erro, veio %+v", got)
			}
			if errors.Is(err, ErrCEP) || !strings.HasPrefix(err.Error(), "melhor envio: ") {
				t.Fatalf("erro %v: quer falha da transportadora, sem ErrCEP", err)
			}
		})
	}
}
