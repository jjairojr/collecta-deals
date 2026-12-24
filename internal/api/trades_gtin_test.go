package api

import (
	"net/http"
	"testing"
)

// G1013: o código de barras só grava quando confere. Vazio apaga. Um que não
// confere não é gravado: o antigo fica e os outros campos do mesmo PUT gravam.

func TestUpdateGTINClearsWithEmpty(t *testing.T) {
	s, _, _ := purchaseServer(t)
	order := newOrder(t, s, `{"date":"2026-12-20","store":"Distribuidora"}`)
	item := addItem(t, s, order.ID, "onepiece", `{"kind":"sealed","name":"Booster Box OP-16","qty":1,"buyBRL":500,"gtin":"7896192380340"}`)
	if item.GTIN != "7896192380340" {
		t.Fatalf("created gtin = %q", item.GTIN)
	}
	code, got := putTrade(t, s, item.ID, "onepiece", `{"gtin":""}`)
	if code != http.StatusOK || got.GTIN != "" {
		t.Fatalf("clear: status %d, gtin %q; want 200 and empty", code, got.GTIN)
	}
}

func TestUpdateGTINStoresDigitsOnly(t *testing.T) {
	s, _, _ := purchaseServer(t)
	order := newOrder(t, s, `{"date":"2026-12-20","store":"Distribuidora"}`)
	item := addItem(t, s, order.ID, "onepiece", `{"kind":"sealed","name":"Booster Box OP-16","qty":1,"buyBRL":500}`)
	code, got := putTrade(t, s, item.ID, "onepiece", `{"gtin":"789 6192-38034.0"}`)
	if code != http.StatusOK || got.GTIN != "7896192380340" {
		t.Fatalf("status %d, gtin %q; want 200 and 7896192380340", code, got.GTIN)
	}
	// Começa com 2: grava normal (é só o feed que não manda).
	code, got = putTrade(t, s, item.ID, "onepiece", `{"gtin":"2000000000008"}`)
	if code != http.StatusOK || got.GTIN != "2000000000008" {
		t.Fatalf("prefix 2: status %d, gtin %q", code, got.GTIN)
	}
}

func TestUpdateRefusesWrongGTINButSavesTheRest(t *testing.T) {
	for _, bad := range []string{"7896192380341", "78961923803401", "78961923803A0", "7896192"} {
		t.Run(bad, func(t *testing.T) {
			s, _, _ := purchaseServer(t)
			order := newOrder(t, s, `{"date":"2026-12-20","store":"Distribuidora"}`)
			item := addItem(t, s, order.ID, "onepiece", `{"kind":"sealed","name":"Booster Box OP-16","qty":1,"buyBRL":500,"gtin":"810199502014"}`)
			code, got := putTrade(t, s, item.ID, "onepiece", `{"gtin":"`+bad+`","qty":3,"notes":"caixa amassada"}`)
			if code != http.StatusOK {
				t.Fatalf("status = %d", code)
			}
			if got.GTIN != "810199502014" {
				t.Fatalf("gtin = %q, want the old 810199502014 kept", got.GTIN)
			}
			if got.Qty != 3 || got.Notes != "caixa amassada" {
				t.Fatalf("other fields not saved: %+v", got)
			}
			// E um PUT sem gtin não mexe no código.
			if _, again := putTrade(t, s, item.ID, "onepiece", `{"qty":4}`); again.GTIN != "810199502014" {
				t.Fatalf("PUT without gtin changed it to %q", again.GTIN)
			}
		})
	}
}

func TestCreateWithWrongGTINEntersWithoutCode(t *testing.T) {
	s, _, _ := purchaseServer(t)
	order := newOrder(t, s, `{"date":"2026-12-20","store":"Distribuidora"}`)
	for body, want := range map[string]string{
		`{"kind":"sealed","name":"ETB A","qty":1,"buyBRL":300,"gtin":"7896192380341"}`:   "",
		`{"kind":"sealed","name":"ETB B","qty":1,"buyBRL":300,"gtin":"78961923803A0"}`:   "",
		`{"kind":"sealed","name":"ETB C","qty":1,"buyBRL":300,"gtin":"78961923803401"}`:  "",
		`{"kind":"sealed","name":"ETB D","qty":1,"buyBRL":300,"gtin":" 0810199502014 "}`: "0810199502014",
		`{"kind":"accessory","name":"Sleeve E","qty":1,"buyBRL":30,"gtin":"96385074"}`:   "96385074",
	} {
		item := addItem(t, s, order.ID, "onepiece", body)
		if item.GTIN != want {
			t.Errorf("%s: gtin = %q, want %q", body, item.GTIN, want)
		}
		if item.Name == "" || item.Qty != 1 {
			t.Errorf("%s: item not created whole: %+v", body, item)
		}
	}
}
