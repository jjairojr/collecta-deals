package api

import (
	"context"
	"net/http"
	"net/url"
	"testing"
	"time"
)

// O painel arruma o código dos Correios digitado com espaço ou minúscula. Gravar o mesmo
// código arrumado não é aviso novo para o cliente; código novo é.
func TestTidiedTrackingIsNotSentAgain(t *testing.T) {
	admin := map[string]string{"X-Admin-Token": "admin"}
	save := func(t *testing.T, f *postSaleFixture, id, code string) {
		t.Helper()
		if rec := f.do(t, http.MethodPatch, "/api/orders/"+id, map[string]string{"trackingCode": code}, admin); rec.Code != http.StatusOK {
			t.Fatalf("gravar %q: %d %s", code, rec.Code, rec.Body.String())
		}
	}
	const typed, tidy, fresh = "aa 123 456 785 br", "AA123456785BR", "AA987654321BR"

	t.Run("envio direto", func(t *testing.T) {
		f := postSaleServer(t)
		o := f.shippedOrder(t, typed)
		sends := func() int {
			t.Helper()
			f.s.postSaleTick(context.Background())
			return len(f.sender.all())
		}
		if n := sends(); n != 1 {
			t.Fatalf("primeiro aviso: %d envios", n)
		}
		f.now = f.now.Add(trackingRetry + time.Minute)
		save(t, f, o.ID, tidy)
		if n := sends(); n != 1 {
			t.Fatalf("código só arrumado: %d envios, queria 1", n)
		}
		save(t, f, o.ID, fresh)
		if n := sends(); n != 2 {
			t.Fatalf("código novo: %d envios, queria 2", n)
		}
		if got := f.sender.all()[1].params[2]; got != fresh {
			t.Fatalf("avisou %q, queria %q", got, fresh)
		}
	})

	t.Run("pela fila", func(t *testing.T) {
		f := openBotServer(t)
		o := f.shippedOrder(t, typed)
		first := f.claim(t)
		if len(first.Items) != 1 {
			t.Fatalf("primeiro aviso: %+v", first)
		}
		// O código é arrumado com o aviso já a caminho.
		save(t, f, o.ID, tidy)
		if rec := f.agentPost(t, "/api/postsale/agent/outbox/"+url.PathEscape(first.Items[0].ID)+"/delivered", nil); rec.Code != http.StatusOK {
			t.Fatalf("entregue: %d %s", rec.Code, rec.Body.String())
		}
		f.now = f.now.Add(trackingRetry + time.Minute)
		if again := f.claim(t); len(again.Items) != 0 {
			t.Fatalf("código só arrumado voltou para a fila: %+v", again)
		}
		save(t, f, o.ID, fresh)
		if next := f.claim(t); len(next.Items) != 1 {
			t.Fatalf("código novo não avisou: %+v", next)
		}
	})
}
