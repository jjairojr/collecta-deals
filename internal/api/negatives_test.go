package api

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"opdeals/internal/logx"
	"opdeals/internal/trades"
)

func send(h http.HandlerFunc, id, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPost, "/api/x?game=onepiece", strings.NewReader(body))
	req.SetPathValue("id", id)
	rec := httptest.NewRecorder()
	h(rec, req)
	return rec
}

func TestNegativeValuesAreRefusedAndNothingIsSaved(t *testing.T) {
	s, op, _ := purchaseServer(t)
	order := newOrder(t, s, `{"date":"2026-12-01","store":"Copag","shippingBRL":20}`)
	item := addItem(t, s, order.ID, "onepiece", `{"number":"OP16-080","name":"Teach","set":"OP16","qty":2,"buyBRL":100}`)
	before, err := op.List()
	if err != nil {
		t.Fatal(err)
	}

	card := `{"number":"OP16-081","name":"Doc Q","set":"OP16","qty":1,"buyBRL":10,%s}`
	listing := fmt.Sprintf(`{"items":[{"id":%q,%%s}]}`, item.ID)
	cases := []struct {
		name  string
		h     http.HandlerFunc
		id    string
		body  string
		field string
	}{
		{"item novo", s.handleTradesCreate, "", card, `"qty":-1|A quantidade não pode ser negativa.`},
		{"item novo", s.handleTradesCreate, "", card, `"buyBRL":-0.01|O preço pago não pode ser negativo.`},
		{"item novo", s.handleTradesCreate, "", card, `"shippingBRL":-5|O frete do item não pode ser negativo.`},
		{"item novo", s.handleTradesCreate, "", card, `"askBRL":-5|O preço no site não pode ser negativo.`},
		{"item na compra", s.handlePurchaseItemCreate, order.ID, card, `"qty":-1|A quantidade não pode ser negativa.`},
		{"item na compra", s.handlePurchaseItemCreate, order.ID, card, `"buyBRL":-10|O preço pago não pode ser negativo.`},
		{"edição", s.handleTradesUpdate, item.ID, `{%s}`, `"qty":-3|A quantidade não pode ser negativa.`},
		{"edição", s.handleTradesUpdate, item.ID, `{%s}`, `"buyBRL":-3|O preço pago não pode ser negativo.`},
		{"edição", s.handleTradesUpdate, item.ID, `{%s}`, `"refUSD":-3|A referência de mercado não pode ser negativa.`},
		{"edição", s.handleTradesUpdate, item.ID, `{%s}`, `"manualBRL":-3|O valor atual não pode ser negativo.`},
		{"edição", s.handleTradesUpdate, item.ID, `{%s}`, `"notes":"x","sellPrice":-3|O valor da venda não pode ser negativo.`},
		{"venda", s.handleTradesSell, item.ID, `{"sellCurrency":"BRL",%s}`, `"qty":-1,"sellPrice":10|A quantidade não pode ser negativa.`},
		{"venda", s.handleTradesSell, item.ID, `{"sellCurrency":"BRL",%s}`, `"qty":1,"sellPrice":-10|O valor da venda não pode ser negativo.`},
		{"vitrine", s.handleTradesListings, "", listing, `"askBRL":-10,"listed":true|O preço no site não pode ser negativo.`},
		{"vitrine", s.handleTradesListings, "", listing, `"askBRL":10,"cardBRL":-12|O preço no cartão não pode ser negativo.`},
		{"Liga", s.handleTradesLiga, "", listing, `"ligaListed":true,"ligaQty":-1|A quantidade na Liga não pode ser negativa.`},
		{"Liga", s.handleTradesLiga, "", listing, `"ligaListed":true,"ligaQty":1,"ligaPriceBRL":-1|O preço na Liga não pode ser negativo.`},
		{"compra", s.handlePurchasesCreate, "", `{"date":"2026-12-02",%s}`, `"shippingBRL":-1|O frete da compra não pode ser negativo.`},
		{"compra", s.handlePurchasesUpdate, order.ID, `{"date":"2026-12-02",%s}`, `"shippingBRL":-1|O frete da compra não pode ser negativo.`},
	}
	for _, c := range cases {
		field, want, _ := strings.Cut(c.field, "|")
		rec := send(c.h, c.id, fmt.Sprintf(c.body, field))
		if got := strings.TrimSpace(rec.Body.String()); rec.Code != http.StatusBadRequest || got != want {
			t.Errorf("%s com %s: %d %q, quero 400 %q", c.name, field, rec.Code, got, want)
		}
	}

	after, err := op.List()
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(before, after) {
		t.Fatalf("recusa gravou: %+v", after)
	}
	if resp := purchasesOf(t, s); len(resp.Purchases) != 1 || resp.Purchases[0].ShippingBRL != 20 || resp.Purchases[0].Date != "2026-12-01" {
		t.Fatalf("recusa mudou a compra: %+v", resp.Purchases)
	}
}

// O que já está gravado negativo abre igual, aceita mudar outro campo e pode ser corrigido.
func TestStoredNegativeStillOpensAndCanBeFixed(t *testing.T) {
	s, _, _ := purchaseServer(t)
	path := filepath.Join(t.TempDir(), "antigo.json")
	old := `[{"id":"velho","number":"OP01-001","name":"Zoro","set":"OP01","qty":2,"buyBRL":-15.5,"shippingBRL":-2,"askBRL":-7,"status":"holding"}]`
	if err := os.WriteFile(path, []byte(old), 0o600); err != nil {
		t.Fatal(err)
	}
	st := trades.NewStore(path, logx.New(io.Discard))
	s.games["onepiece"].Trades = st

	if rec := send(s.handleTradesList, "", ""); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"buyBRL":-15.5`) {
		t.Fatalf("lista = %d %s", rec.Code, rec.Body)
	}
	if raw, err := os.ReadFile(path); err != nil || string(raw) != old {
		t.Fatalf("abrir mudou o arquivo: %s (%v)", raw, err)
	}
	if rec := send(s.handleTradesUpdate, "velho", `{"notes":"conferir","buyBRL":-15.5}`); rec.Code != http.StatusOK {
		t.Fatalf("outro campo = %d %s", rec.Code, rec.Body)
	}
	if rec := send(s.handleTradesUpdate, "velho", `{"buyBRL":-15}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("outro negativo = %d %s", rec.Code, rec.Body)
	}
	if rec := send(s.handleTradesListings, "", `{"items":[{"id":"velho","askBRL":-7,"featured":true}]}`); rec.Code != http.StatusOK {
		t.Fatalf("vitrine com o preço gravado = %d %s", rec.Code, rec.Body)
	}
	if rec := send(s.handleTradesUpdate, "velho", `{"buyBRL":15.5,"shippingBRL":2}`); rec.Code != http.StatusOK {
		t.Fatalf("correção = %d %s", rec.Code, rec.Body)
	}
	all, err := st.List()
	if err != nil || len(all) != 1 || all[0].BuyBRL != 15.5 || all[0].ShippingBRL != 2 || all[0].Notes != "conferir" {
		t.Fatalf("gravado = %+v (%v)", all, err)
	}
}
