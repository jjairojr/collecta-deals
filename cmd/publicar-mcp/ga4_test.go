package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"opdeals/internal/gaevents"
)

const ga4TestSecret = "segredo-do-ga-nao-vaza"

func ga4PanelStub(t *testing.T, hits []gaevents.Hit) *app {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Admin-Token") != "adm" {
			http.Error(w, "token", http.StatusUnauthorized)
			return
		}
		if r.URL.Path != "/api/ga/events" {
			http.NotFound(w, r)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"hits": hits, "skipped": map[string]int{"site_sem_ga": 2}})
	}))
	t.Cleanup(srv.Close)
	return newApp(config{OpdealsURL: srv.URL, AdminToken: "adm", DataDir: t.TempDir()}, http.DefaultClient, time.Now)
}

type gaCall struct {
	path, query, body string
}

type gaStub struct {
	mu    sync.Mutex
	calls []gaCall
	srv   *httptest.Server
}

func newGAStub(t *testing.T, status int) *gaStub {
	g := &gaStub{}
	g.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		g.mu.Lock()
		g.calls = append(g.calls, gaCall{r.URL.Path, r.URL.RawQuery, string(b)})
		g.mu.Unlock()
		if r.URL.Path == "/debug/mp/collect" {
			_, _ = w.Write([]byte(`{"validationMessages":[]}`))
			return
		}
		w.WriteHeader(status)
	}))
	t.Cleanup(g.srv.Close)
	return g
}

func someHits() []gaevents.Hit {
	now := time.Now()
	purchase := gaevents.Body{ClientID: "123.456", TimestampMicros: now.UnixMicro(), Events: []gaevents.Event{{Name: gaevents.Purchase, Params: gaevents.Params{
		TransactionID: "abc", Currency: gaevents.Currency, Value: 180.81, Shipping: 20, SessionID: "1765400000", EngagementTimeMsec: 1,
		Items: []gaevents.Item{{ItemID: "Booster JP", ItemName: "Booster JP", Price: 160.81, Quantity: 1}},
	}}}}
	refund := gaevents.Body{ClientID: "123.456", TimestampMicros: now.UnixMicro(), Events: []gaevents.Event{{Name: gaevents.Refund, Params: gaevents.Params{
		TransactionID: "def", Currency: gaevents.Currency, Value: 1378.85, EngagementTimeMsec: 1,
	}}}}
	return []gaevents.Hit{
		{Key: "ga-purchase-abc", At: now, Body: purchase},
		{Key: "ga-refund-def", At: now, Body: refund},
	}
}

func readAdLog(t *testing.T, a *app) string {
	t.Helper()
	b, _ := os.ReadFile(filepath.Join(a.cfg.DataDir, "anuncios.log"))
	return string(b)
}

func TestSendGA4OncePerHit(t *testing.T) {
	a := ga4PanelStub(t, someHits())
	g := newGAStub(t, http.StatusNoContent)
	cfg := ga4Config{MeasurementID: "G-TESTE", APISecret: ga4TestSecret, BaseURL: g.srv.URL}
	res, err := sendGA4(context.Background(), a, http.DefaultClient, cfg)
	if err != nil || res.Sent != 2 || res.Failed != 0 {
		t.Fatalf("primeira rodada = %+v %v", res, err)
	}
	if len(g.calls) != 2 || g.calls[0].path != "/mp/collect" ||
		!strings.Contains(g.calls[0].query, "measurement_id=G-TESTE") ||
		!strings.Contains(g.calls[0].body, `"client_id":"123.456"`) ||
		!strings.Contains(g.calls[0].body, `"transaction_id":"abc"`) ||
		!strings.Contains(g.calls[1].body, `"name":"refund"`) {
		t.Fatalf("envios = %+v", g.calls)
	}
	res, err = sendGA4(context.Background(), a, http.DefaultClient, cfg)
	if err != nil || res.Sent != 0 || res.Already != 2 || len(g.calls) != 2 {
		t.Fatalf("segunda rodada mandou de novo: %+v %v %d", res, err, len(g.calls))
	}
	log := readAdLog(t, a)
	if !strings.Contains(log, "GA: 2 enviados, 0 já enviados, 0 falharam; fora: 2 do site sem cookie do GA") {
		t.Fatalf("log = %q", log)
	}
	if strings.Contains(log, ga4TestSecret) || strings.Contains(log, "123.456") {
		t.Fatalf("log com segredo ou id do visitante: %q", log)
	}
}

func TestSendGA4DebugDoesNotMarkSent(t *testing.T) {
	a := ga4PanelStub(t, someHits())
	g := newGAStub(t, http.StatusNoContent)
	cfg := ga4Config{MeasurementID: "G-TESTE", APISecret: ga4TestSecret, BaseURL: g.srv.URL, Debug: true}
	res, err := sendGA4(context.Background(), a, http.DefaultClient, cfg)
	if err != nil || res.Sent != 2 || g.calls[0].path != "/debug/mp/collect" {
		t.Fatalf("teste = %+v %v %+v", res, err, g.calls)
	}
	cfg.Debug = false
	res, err = sendGA4(context.Background(), a, http.DefaultClient, cfg)
	if err != nil || res.Sent != 2 || res.Already != 0 {
		t.Fatalf("depois do teste a rodada de verdade não mandou: %+v %v", res, err)
	}
	if !strings.Contains(readAdLog(t, a), "(teste): resposta do GA: {\"validationMessages\":[]}") {
		t.Fatalf("log do teste = %q", readAdLog(t, a))
	}
}

func TestSendGA4ErrorsHideSecret(t *testing.T) {
	a := ga4PanelStub(t, someHits())
	// GA recusando: tenta de novo na próxima rodada.
	g := newGAStub(t, http.StatusBadRequest)
	cfg := ga4Config{MeasurementID: "G-TESTE", APISecret: ga4TestSecret, BaseURL: g.srv.URL}
	res, err := sendGA4(context.Background(), a, http.DefaultClient, cfg)
	if err == nil || res.Failed != 2 || res.Sent != 0 {
		t.Fatalf("recusa = %+v %v", res, err)
	}
	// Endereço que não responde: o erro de rede vem sem o endereço.
	cfg.BaseURL = "http://127.0.0.1:1"
	res, err = sendGA4(context.Background(), a, http.DefaultClient, cfg)
	if err == nil || res.Failed != 2 {
		t.Fatalf("rede = %+v %v", res, err)
	}
	if strings.Contains(err.Error(), ga4TestSecret) || strings.Contains(err.Error(), "api_secret") {
		t.Fatalf("erro com o segredo: %v", err)
	}
	if log := readAdLog(t, a); strings.Contains(log, ga4TestSecret) || !strings.Contains(log, "GA não enviado: GA ga-purchase-abc") {
		t.Fatalf("log = %q", log)
	}
}

func TestSendGA4NeedsConfig(t *testing.T) {
	a := ga4PanelStub(t, someHits())
	if _, err := sendGA4(context.Background(), a, http.DefaultClient, ga4Config{MeasurementID: "G-TESTE"}); err == nil {
		t.Fatal("sem segredo devia falhar")
	}
}
