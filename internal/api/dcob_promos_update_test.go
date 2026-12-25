package api

import (
	"net/http"
	"testing"

	"opdeals/internal/promos"
)

// D-COB: editar um cupom com um campo de tipo errado, ou com JSON quebrado, tem
// que dar 400 e não gravar nada. Hoje duas checagens cobrem isso (a prova antes de
// gravar e o erro do patch); os testes caem se as duas sumirem, e a da prova
// também cai sozinha, porque sem ela a edição recusada regrava o cupom.

func TestDCOBPromosUpdateWrongTypeIs400AndSavesNothing(t *testing.T) {
	cases := []struct {
		name, body string
	}{
		{"percentBps em texto", `{"percentBps":"dez"}`},
		{"active em texto", `{"active":"sim"}`},
		{"valueCents com centavo quebrado", `{"valueCents":1.5}`},
		{"tipo certo junto com tipo errado", `{"active":false,"maxUses":"muitos"}`},
		{"JSON quebrado", `{"active":`},
		{"lista no lugar do objeto", `[{"active":false}]`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := checkoutServer(t)
			f.addPromo(t, promos.Promo{Code: "TESTE10", Kind: promos.KindPercent, PercentBps: 1000, MaxUses: 3, Active: true, Notes: "cupom inventado"})
			before, err := f.s.Checkout.Promos.Get("TESTE10")
			if err != nil {
				t.Fatal(err)
			}
			rec := f.dcobRaw(t, http.MethodPut, "/api/promos/teste10", tc.body, adminHeaders)
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("%s: %d %s", tc.body, rec.Code, rec.Body.String())
			}
			after, err := f.s.Checkout.Promos.Get("TESTE10")
			if err != nil {
				t.Fatal(err)
			}
			if after != before {
				t.Fatalf("cupom mudou com edição recusada:\nantes  %+v\ndepois %+v", before, after)
			}
		})
	}
}

func TestDCOBPromosUpdateRightTypeStillSaves(t *testing.T) {
	f := checkoutServer(t)
	f.addPromo(t, promos.Promo{Code: "TESTE10", Kind: promos.KindPercent, PercentBps: 1000, MaxUses: 3, Active: true})
	rec := f.dcobRaw(t, http.MethodPut, "/api/promos/teste10", `{"maxUses":5,"notes":"cupom inventado"}`, adminHeaders)
	if rec.Code != http.StatusOK {
		t.Fatalf("edição boa: %d %s", rec.Code, rec.Body.String())
	}
	got, err := f.s.Checkout.Promos.Get("TESTE10")
	if err != nil {
		t.Fatal(err)
	}
	if got.MaxUses != 5 || got.Notes != "cupom inventado" || got.PercentBps != 1000 || !got.Active {
		t.Fatalf("edição boa: %+v", got)
	}
}
