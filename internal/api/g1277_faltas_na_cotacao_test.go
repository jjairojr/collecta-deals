package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"opdeals/internal/shipping"
)

type quoteWithLines struct {
	Services []shipping.Service `json:"services"`
	Lines    []lineProblem      `json:"lines"`
}

// G1277: a cotação 200 traz as faltas em "lines", no formato do 409 out_of_stock do
// pedido. Os serviços e os valores do frete ficam iguais aos de sem falta.
func TestShippingQuoteTellsShortages(t *testing.T) {
	ask := func(t *testing.T, body any) (quoteWithLines, string) {
		t.Helper()
		f := checkoutServer(t)
		rec := f.do(t, http.MethodPost, "/api/shipping/quote", body, storefrontHeaders())
		var out quoteWithLines
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusOK {
			t.Fatalf("%d %s", rec.Code, rec.Body.String())
		}
		return out, rec.Body.String()
	}
	sameServices := func(t *testing.T, got []shipping.Service) {
		t.Helper()
		if len(got) != 4 || got[0].ID != 17 || got[0].PriceBRL != 12 || got[1].ID != 2 || got[1].PriceBRL != 35.1 ||
			got[2].ID != shipping.PickupServiceID || got[3].ID != shipping.JoinServiceID {
			t.Fatalf("serviços mudaram: %+v", got)
		}
	}

	t.Run("pede 9, tem 3", func(t *testing.T) {
		out, raw := ask(t, quoteBody("01310-100", 9))
		if len(out.Lines) != 1 || out.Lines[0].SKU != teachSKU || out.Lines[0].Available != 3 {
			t.Fatalf("faltas: %s", raw)
		}
		sameServices(t, out.Services)
	})
	t.Run("item que saiu da loja", func(t *testing.T) {
		out, raw := ask(t, map[string]any{"cep": "01310-100", "lines": []map[string]any{
			{"sku": "single|onepiece|sumiu|op01-001||", "qty": 1, "unitCents": 1000},
			{"sku": teachSKU, "qty": 1, "unitCents": 25000},
		}})
		if len(out.Lines) != 1 || out.Lines[0].SKU != "single|onepiece|sumiu|op01-001||" || out.Lines[0].Available != 0 {
			t.Fatalf("faltas: %s", raw)
		}
		sameServices(t, out.Services)
	})
	t.Run("sem falta, sem lines", func(t *testing.T) {
		out, raw := ask(t, quoteBody("01310-100", 3))
		if strings.Contains(raw, `"lines"`) {
			t.Fatalf("lines sem falta: %s", raw)
		}
		sameServices(t, out.Services)
	})
}
