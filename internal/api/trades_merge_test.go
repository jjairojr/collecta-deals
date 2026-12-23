package api

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"opdeals/internal/logx"
	"opdeals/internal/purchases"
	"opdeals/internal/trades"
)

type mergeReply struct {
	trades.Trade
	Warning string `json:"warning"`
}

func mergeTrades(t *testing.T, s *Server, gameID string, ids ...string) (int, string, mergeReply) {
	t.Helper()
	body, err := json.Marshal(map[string][]string{"ids": ids})
	if err != nil {
		t.Fatal(err)
	}
	rec := httptest.NewRecorder()
	s.handleTradesMerge(rec, httptest.NewRequest(http.MethodPost, "/api/trades/merge?game="+gameID, strings.NewReader(string(body))))
	var out mergeReply
	if rec.Code == http.StatusOK {
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
	}
	return rec.Code, rec.Body.String(), out
}

// mergeOrderServer devolve o servidor com o arquivo de compras num caminho
// conhecido, para o teste poder estragá-lo.
func mergeOrderServer(t *testing.T) (*Server, string) {
	t.Helper()
	s, _, _ := twoGameServer(t)
	path := filepath.Join(t.TempDir(), "purchases.json")
	s.purchases = purchases.NewStore(path, logx.New(io.Discard))
	return s, path
}

// G1014: a tela não decide sozinha. O servidor recusa juntar selados de
// produtos diferentes com 400 e a frase que a tela mostra.
func TestMergeHandlerRefusesDifferentSealed(t *testing.T) {
	s, _, _ := twoGameServer(t)
	a := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Booster Box OP-16","qty":1,"buyBRL":500}`)
	b := createTrade(t, s, "onepiece", `{"kind":"sealed","name":"Booster Box OP-15","qty":1,"buyBRL":450}`)

	code, body, _ := mergeTrades(t, s, "onepiece", a.ID, b.ID)
	if code != http.StatusBadRequest {
		t.Fatalf("status = %d, quero 400: %s", code, body)
	}
	if !strings.Contains(body, trades.ErrMergeMixed.Error()) {
		t.Fatalf("corpo = %q, quero a frase da recusa", body)
	}
}

func TestMergeHandlerRefusalsAndMissing(t *testing.T) {
	s, _, _ := twoGameServer(t)
	a := createTrade(t, s, "onepiece", `{"number":"OP02-121","name":"Kuzan","qty":1,"buyBRL":50}`)
	b := createTrade(t, s, "onepiece", `{"number":"OP02-121","name":"Kuzan","qty":1,"buyBRL":60}`)

	if code, body, _ := mergeTrades(t, s, "onepiece", a.ID); code != http.StatusBadRequest {
		t.Fatalf("um só: status = %d, quero 400: %s", code, body)
	}
	if code, body, _ := mergeTrades(t, s, "onepiece", a.ID, "nao-existe"); code != http.StatusNotFound {
		t.Fatalf("id desconhecido: status = %d, quero 404: %s", code, body)
	}
	code, body, out := mergeTrades(t, s, "onepiece", a.ID, b.ID)
	if code != http.StatusOK || out.Qty != 2 || out.Warning != "" {
		t.Fatalf("juntar cartas: status = %d qty = %d aviso = %q: %s", code, out.Qty, out.Warning, body)
	}
}

// Cartas de versões diferentes continuam juntando: é escolha do dono.
func TestMergeHandlerKeepsMergingCardVersions(t *testing.T) {
	s, _, _ := twoGameServer(t)
	a := createTrade(t, s, "onepiece", `{"number":"OP02-121","name":"Kuzan","variant":"Parallel","qty":1,"buyBRL":50}`)
	b := createTrade(t, s, "onepiece", `{"number":"OP04-001","name":"Kuzan","qty":1,"buyBRL":60}`)
	if code, body, _ := mergeTrades(t, s, "onepiece", a.ID, b.ID); code != http.StatusOK {
		t.Fatalf("status = %d, quero 200: %s", code, body)
	}
}

// Juntar lotes de um pedido redivide o frete do pedido, sem aviso.
func TestMergeHandlerReallocatesOrderShipping(t *testing.T) {
	s, _ := mergeOrderServer(t)
	order := newOrder(t, s, `{"date":"2026-12-20","store":"Loja Teste","shippingBRL":30}`)
	a := addItem(t, s, order.ID, "onepiece", `{"kind":"sealed","name":"Booster Box OP-16","qty":1,"buyBRL":500}`)
	b := addItem(t, s, order.ID, "onepiece", `{"kind":"sealed","name":"Booster Box OP-16","qty":1,"buyBRL":500}`)

	code, body, out := mergeTrades(t, s, "onepiece", a.ID, b.ID)
	if code != http.StatusOK || out.Warning != "" {
		t.Fatalf("status = %d aviso = %q: %s", code, out.Warning, body)
	}
	if out.Qty != 2 || out.PurchaseID != order.ID {
		t.Fatalf("juntado = qty %d pedido %q", out.Qty, out.PurchaseID)
	}
	if out.OrderShippingBRL != 30 {
		t.Fatalf("frete do pedido no lote = %v, quero 30", out.OrderShippingBRL)
	}
}

// G1015: o lote já foi juntado quando a divisão do frete falha. Um erro faria a
// pessoa repetir, e a repetição daria 404. A resposta é 200 com o aviso para
// refazer o frete, e o estoque mostra o lote juntado.
func TestMergeHandlerWarnsWhenShippingFails(t *testing.T) {
	s, path := mergeOrderServer(t)
	order := newOrder(t, s, `{"date":"2026-12-20","store":"Loja Teste","shippingBRL":30}`)
	a := addItem(t, s, order.ID, "onepiece", `{"kind":"sealed","name":"Booster Box OP-16","qty":1,"buyBRL":500}`)
	b := addItem(t, s, order.ID, "onepiece", `{"kind":"sealed","name":"Booster Box OP-16","qty":1,"buyBRL":500}`)
	if err := os.WriteFile(path, []byte("{"), 0o644); err != nil {
		t.Fatal(err)
	}

	code, body, out := mergeTrades(t, s, "onepiece", a.ID, b.ID)
	if code != http.StatusOK {
		t.Fatalf("status = %d, quero 200 com aviso: %s", code, body)
	}
	if out.Warning != mergeShippingWarning {
		t.Fatalf("aviso = %q, quero %q", out.Warning, mergeShippingWarning)
	}
	if !strings.Contains(out.Warning, "Juntado") || !strings.Contains(out.Warning, "frete") {
		t.Fatalf("aviso não diz que juntou e que falta o frete: %q", out.Warning)
	}
	if out.Qty != 2 || out.ID == "" {
		t.Fatalf("lote devolvido = %+v", out.Trade)
	}
	all, err := s.games["onepiece"].Trades.List()
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 1 || all[0].ID != out.ID || all[0].Qty != 2 {
		t.Fatalf("estoque depois = %+v, quero um lote só com 2", all)
	}
	// Repetir não ajuda: os lotes de antes já não existem.
	if code, _, _ := mergeTrades(t, s, "onepiece", a.ID, b.ID); code != http.StatusNotFound {
		t.Fatalf("repetir: status = %d, quero 404", code)
	}
}

// Um erro do disco ao salvar o lote juntado é do servidor (500), não de quem
// pediu (400).
func TestMergeHandlerDiskErrorIsServerError(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root escreve em pasta só de leitura")
	}
	dir := t.TempDir()
	st := trades.NewStore(filepath.Join(dir, "trades.json"), logx.New(io.Discard))
	s, _, _ := twoGameServer(t)
	s.games["onepiece"].Trades = st
	a := createTrade(t, s, "onepiece", `{"number":"OP02-121","name":"Kuzan","qty":1,"buyBRL":50}`)
	b := createTrade(t, s, "onepiece", `{"number":"OP02-121","name":"Kuzan","qty":1,"buyBRL":60}`)
	if err := os.Chmod(dir, 0o555); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chmod(dir, 0o755) })

	if code, body, _ := mergeTrades(t, s, "onepiece", a.ID, b.ID); code != http.StatusInternalServerError {
		t.Fatalf("status = %d, quero 500: %s", code, body)
	}
}
