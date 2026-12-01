package mercadopago

import (
	"slices"
	"testing"
	"time"
)

func excludedTypes(method Method, installments int) ([]string, int) {
	pm := paymentMethods(method, installments)
	out := make([]string, 0, len(pm.ExcludedPaymentTypes))
	for _, t := range pm.ExcludedPaymentTypes {
		out = append(out, t.ID)
	}
	return out, pm.Installments
}

func TestPaymentMethods(t *testing.T) {
	cases := []struct {
		method       Method
		installments int
		excluded     []string
		allowed      []string
		want         int
	}{
		{MethodPix, 6, []string{"ticket", "credit_card", "debit_card"}, []string{"bank_transfer"}, 1},
		{MethodCard, 6, []string{"ticket", "bank_transfer"}, []string{"credit_card"}, 6},
		{"", 12, []string{"ticket"}, []string{"bank_transfer", "credit_card"}, 12},
	}
	for _, c := range cases {
		got, n := excludedTypes(c.method, c.installments)
		for _, id := range c.excluded {
			if !slices.Contains(got, id) {
				t.Fatalf("%q: %s not excluded (%v)", c.method, id, got)
			}
		}
		for _, id := range c.allowed {
			if slices.Contains(got, id) {
				t.Fatalf("%q: %s excluded (%v)", c.method, id, got)
			}
		}
		if n != c.want {
			t.Fatalf("%q: installments %d want %d", c.method, n, c.want)
		}
	}
}

func TestBuildRequestSendsRiskData(t *testing.T) {
	now := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	paid := now.Add(-48 * time.Hour)
	req := buildRequest(PreferenceInput{
		OrderID: "abc",
		Items: []Item{
			{ID: "sku-1", Title: "Teach", Description: "single · onepiece", PictureURL: "https://img.test/teach.jpg", Category: CategoryCollectibles, Qty: 2, UnitBRL: 250},
			{ID: "frete", Title: "Frete", Qty: 1, UnitBRL: 12},
		},
		Payer:     Payer{Name: "Ana Souza Lima", Email: "ana@example.com", Phone: "11999998888", CPF: "52998224725", LastPurchase: paid},
		Address:   Address{ZipCode: "04538132", Street: "Av. Faria Lima", Number: "1000", Complement: "ap 12", City: "São Paulo", State: "SP"},
		DeviceID:  "device-1",
		ExpiresAt: now.Add(30 * time.Minute),
	}, now)

	first := req.Items[0]
	if first.Description != "single · onepiece" || first.PictureURL != "https://img.test/teach.jpg" || first.CategoryID != CategoryCollectibles {
		t.Fatalf("item = %+v", first)
	}
	if req.Items[1].CategoryID != categoryOther {
		t.Fatalf("freight category = %q", req.Items[1].CategoryID)
	}
	if req.Payer.Name != "Ana" || req.Payer.Surname != "Souza Lima" || req.Payer.IsFirstPurchaseOnline {
		t.Fatalf("payer = %+v", req.Payer)
	}
	if req.Payer.LastPurchase == nil || !req.Payer.LastPurchase.Equal(paid) {
		t.Fatalf("last purchase = %v", req.Payer.LastPurchase)
	}
	if req.Payer.Address == nil || req.Payer.Address.ZipCode != "04538132" || req.Payer.Address.StreetName != "Av. Faria Lima" || req.Payer.Address.StreetNumber != "1000" {
		t.Fatalf("payer address = %+v", req.Payer.Address)
	}
	to := req.Shipments.ReceiverAddress
	if to.ZipCode != "04538132" || to.CityName != "São Paulo" || to.StateName != "SP" || to.Apartment != "ap 12" || to.StreetNumber != "1000" {
		t.Fatalf("receiver = %+v", to)
	}
	if req.DeviceID != "device-1" {
		t.Fatalf("device = %q", req.DeviceID)
	}
}

func TestBuildRequestWithoutAddressOrHistory(t *testing.T) {
	now := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	req := buildRequest(PreferenceInput{
		Items: []Item{{ID: "sku-1", Title: "Teach", Qty: 1, UnitBRL: 250}},
		Payer: Payer{Name: "Ana Souza", FirstPurchase: true},
	}, now)
	if req.Shipments != nil || req.Payer.Address != nil {
		t.Fatalf("pickup must send no address: %+v %+v", req.Shipments, req.Payer.Address)
	}
	if !req.Payer.IsFirstPurchaseOnline || req.Payer.LastPurchase != nil {
		t.Fatalf("payer = %+v", req.Payer)
	}
}
