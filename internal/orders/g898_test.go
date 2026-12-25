package orders

import (
	"bytes"
	"encoding/json"
	"os"
	"testing"
	"time"
)

// rawOrder é o pedido id como está no arquivo, byte a byte.
func rawOrder(t *testing.T, s *Store, id string) []byte {
	t.Helper()
	body, err := os.ReadFile(s.path)
	if err != nil {
		t.Fatal(err)
	}
	var all []json.RawMessage
	if err := json.Unmarshal(body, &all); err != nil {
		t.Fatal(err)
	}
	for _, raw := range all {
		var o struct{ ID string }
		if err := json.Unmarshal(raw, &o); err != nil {
			t.Fatal(err)
		}
		if o.ID == id {
			return raw
		}
	}
	t.Fatalf("pedido %s fora do arquivo", id)
	return nil
}

// G898 (iii): a view do CreateBeside é cópia rasa. O cancelPending sobre ela não pode
// mudar, por ponteiro ou fatia, nada da anterior que vai ao disco: MP, Pix, Lines,
// Coupons, Promo, Vault.
func TestCreateBesideLeavesPreviousOnDiskByteForByte(t *testing.T) {
	s := testStore(t)
	now := time.Now().UTC().Truncate(time.Second)
	prev := Order{
		ID: "prev", Number: 7, Status: StatusPending,
		Lines: []Line{{SKU: "s1", Name: "Booster", Qty: 2, UnitBRL: 250, TradeIDs: []string{"t1", "t2"}}},
		Buyer: Buyer{Name: "Teste", Email: "teste@exemplo.invalid", CPF: "00000000000"},
		MP: MP{
			PreferenceID: "pref-1", InitPoint: "https://mp.invalid/1", SiteCardKeys: []string{"k1"},
			Attempts: []PaymentAttempt{{PaymentID: 11, Status: "pending", FirstSeenAt: now, LastSeenAt: now}},
			Pix:      &PixCharge{PaymentID: 11, Code: "pix-code", ExpiresAt: now.Add(time.Hour)},
		},
		CollectaUserID: "u1",
		Coupons:        []Coupon{{ID: "c1", Code: "CUPOM", ValueBRL: 10}},
		Promo:          &Promo{Code: "NOVIDADE", PercentBps: 500, ValueBRL: 5, SKUs: []string{"s1"}},
		Vault:          &Vault{PixBRL: 500, Place: "A1"},
		Ads:            &AdsContext{UserAgent: "ua", FBP: "fbp"},
		Notes:          "nota antiga",
		CreatedAt:      now, UpdatedAt: now, ExpiresAt: now.Add(time.Hour),
	}
	if err := s.persist([]Order{prev}); err != nil {
		t.Fatal(err)
	}
	before := bytes.Clone(rawOrder(t, s, "prev"))
	same := func(o Order) bool { return o.Buyer.CPF == prev.Buyer.CPF }
	o, previous, err := s.CreateBeside(same, func(reserved map[string]int, existing []Order) (Order, error) {
		// O build vê a anterior trocada e o estoque dela livre.
		if existing[0].Status != StatusCancelled || reserved["s1"] != 0 {
			t.Fatalf("view: %s, reserva %d", existing[0].Status, reserved["s1"])
		}
		return Order{Lines: []Line{{SKU: "s1", Qty: 3}}, Buyer: prev.Buyer}, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if after := rawOrder(t, s, "prev"); !bytes.Equal(before, after) {
		t.Fatalf("a anterior mudou no disco:\nantes %s\ndepois %s", before, after)
	}
	if len(previous) != 1 || previous[0].Status != StatusPending || previous[0].MP.Pix == nil || previous[0].MP.Pix.Code != "pix-code" {
		t.Fatalf("anteriores devolvidas: %+v", previous)
	}
	if o.Number != 8 {
		t.Fatalf("pedido novo #%d", o.Number)
	}
}

// G898 (i): a anterior paga entre o CreateBeside e o Replace fica, e volta em kept.
func TestReplaceReportsPreviousPaidMidway(t *testing.T) {
	s := testStore(t)
	now := time.Now()
	buyer := Buyer{CPF: "00000000000"}
	if err := s.persist([]Order{{ID: "prev", Number: 1, Status: StatusPending, Buyer: buyer, CreatedAt: now, ExpiresAt: now.Add(time.Hour)}}); err != nil {
		t.Fatal(err)
	}
	same := func(o Order) bool { return o.Buyer.CPF == buyer.CPF }
	o, previous, err := s.CreateBeside(same, func(map[string]int, []Order) (Order, error) { return Order{Buyer: buyer}, nil })
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Update("prev", func(p *Order) { p.Status = StatusPaid; p.MP.Status = "approved" }); err != nil {
		t.Fatal(err)
	}
	cancelled, kept, err := s.Replace([]string{previous[0].ID}, same, "trocado", o.Number)
	if err != nil {
		t.Fatal(err)
	}
	if len(cancelled) != 0 || len(kept) != 1 || kept[0].ID != "prev" || kept[0].Status != StatusPaid {
		t.Fatalf("cancelados %+v, ficaram %+v", cancelled, kept)
	}
}
