package trades

import (
	"errors"
	"math"
	"testing"
)

type sums struct{ qty, cost, freight, sold int64 }

func sumOf(t *testing.T, s *Store) sums {
	t.Helper()
	all, err := s.List()
	if err != nil {
		t.Fatal(err)
	}
	cent := func(v float64) int64 { return int64(math.Round(v * 100)) }
	var out sums
	for _, tr := range all {
		out.qty += int64(tr.Qty)
		out.cost += cent(tr.BuyBRL * float64(tr.Qty))
		out.freight += cent(tr.ShippingBRL) + cent(tr.OrderShippingBRL)
		out.sold += cent(tr.SellPrice)
	}
	return out
}

func siteSale(t *testing.T, s *Store, lot string, qty int, price float64) Trade {
	t.Helper()
	sold, err := s.Sell(lot, Sale{Qty: qty, SellPrice: price, SellCurrency: "BRL", SellDate: "2026-11-02", Buyer: "Ana — Site #7", Channel: ChannelSite})
	if err != nil {
		t.Fatal(err)
	}
	return sold
}

func freightLot(t *testing.T, s *Store, qty int) Trade {
	t.Helper()
	tr, err := s.Add(Trade{Name: "Box", Kind: "sealed", Qty: qty, BuyBRL: 33.37, ShippingBRL: 10.01, OrderShippingBRL: 7.03, BuyDate: "2026-10-01"})
	if err != nil {
		t.Fatal(err)
	}
	return tr
}

// Em partes ou de uma vez, o lote termina com o mesmo custo, frete e quantidade.
func TestUnsellPartsMatchesTheWholeReturn(t *testing.T) {
	for qty := 1; qty <= 9; qty++ {
		for sell := 1; sell <= qty; sell++ {
			whole, parts := newTestStore(t), newTestStore(t)
			a, b := freightLot(t, whole, qty), freightLot(t, parts, qty)
			start := sumOf(t, whole)
			saleA, saleB := siteSale(t, whole, a.ID, sell, 100.01), siteSale(t, parts, b.ID, sell, 100.01)
			if _, err := whole.UnsellSiteSale(saleA.ID); err != nil {
				t.Fatal(err)
			}
			before := sumOf(t, parts)
			var back float64
			for left := sell; left > 0; left-- {
				res, err := parts.UnsellParts([]Part{{SaleID: saleB.ID, Qty: 1}})
				if err != nil {
					t.Fatalf("%d de %d, faltando %d: %v", sell, qty, left, err)
				}
				if len(res) != 1 || res[0].Sale.ID != saleB.ID || res[0].Sale.Qty != 1 || res[0].Restored.Status != "holding" {
					t.Fatalf("volta = %+v", res)
				}
				back += res[0].Sale.SellPrice
				now := sumOf(t, parts)
				if now.qty != before.qty || now.cost != before.cost || now.freight != before.freight || now.sold != before.sold-int64(math.Round(back*100)) {
					t.Fatalf("%d de %d, faltando %d: %+v, era %+v e voltaram %.2f", sell, qty, left, now, before, back)
				}
			}
			if got, want := sumOf(t, parts), sumOf(t, whole); got != want || got != start {
				t.Fatalf("%d de %d: em partes %+v, de uma vez %+v, no começo %+v", sell, qty, got, want, start)
			}
			if _, err := parts.UnsellParts([]Part{{SaleID: saleB.ID, Qty: 1}}); err == nil {
				t.Fatal("voltou mais do que foi vendido")
			}
		}
	}
}

func TestUnsellPartsIsAllOrNothing(t *testing.T) {
	s := newTestStore(t)
	lot := freightLot(t, s, 5)
	sale := siteSale(t, s, lot.ID, 2, 50)
	before := sumOf(t, s)
	for _, parts := range [][]Part{
		{{SaleID: sale.ID, Qty: 1}, {SaleID: "x", Qty: 1}},
		{{SaleID: sale.ID, Qty: 3}},
		{{SaleID: sale.ID, Qty: 0}},
		{{SaleID: lot.ID, Qty: 1}},
	} {
		if _, err := s.UnsellParts(parts); err == nil {
			t.Fatalf("%+v passou", parts)
		}
		all, _ := s.List()
		if got := sumOf(t, s); got != before || len(all) != 2 {
			t.Fatalf("%+v mexeu no estoque: %+v", parts, all)
		}
	}
}

func TestUnsellPartsJoinsWhenTheLotIsGone(t *testing.T) {
	s := newTestStore(t)
	lot := freightLot(t, s, 4)
	sale := siteSale(t, s, lot.ID, 3, 90)
	if err := s.Delete(lot.ID); err != nil {
		t.Fatal(err)
	}
	before := sumOf(t, s)
	first, err := s.UnsellParts([]Part{{SaleID: sale.ID, Qty: 1}})
	if err != nil {
		t.Fatal(err)
	}
	second, err := s.UnsellParts([]Part{{SaleID: sale.ID, Qty: 2}})
	if err != nil {
		t.Fatal(err)
	}
	all, _ := s.List()
	if len(all) != 1 || all[0].Status != "holding" || all[0].Qty != 3 || first[0].Restored.ID != second[0].Restored.ID {
		t.Fatalf("estoque = %+v", all)
	}
	if got := sumOf(t, s); got.cost != before.cost || got.freight != before.freight || got.sold != 0 {
		t.Fatalf("somas = %+v, eram %+v", got, before)
	}
}

func TestResellPutsTheSaleBack(t *testing.T) {
	s := newTestStore(t)
	lot := freightLot(t, s, 5)
	sale := siteSale(t, s, lot.ID, 3, 100)
	before := sumOf(t, s)
	back, err := s.UnsellParts([]Part{{SaleID: sale.ID, Qty: 2}})
	if err != nil {
		t.Fatal(err)
	}
	u := back[0]
	again := Resale{LotID: u.Restored.ID, Sale: Sale{Qty: 2, SellPrice: u.Sale.SellPrice, SellCurrency: "BRL", SellDate: u.Sale.SellDate, Buyer: u.Sale.Buyer, Channel: ChannelSite}}
	sold, err := s.Resell([]Resale{again})
	if err != nil {
		t.Fatal(err)
	}
	if got := sumOf(t, s); got != before {
		t.Fatalf("somas = %+v, eram %+v", got, before)
	}
	if sold[0].SellDate != "2026-11-02" || sold[0].Qty != 2 || sold[0].Buyer != "Ana — Site #7" || ChannelOf(sold[0]) != ChannelSite {
		t.Fatalf("venda = %+v", sold[0])
	}

	// Restam 2 no lote: dois pedidos de 2 não cabem, e nenhum entra.
	var gone *GoneError
	if _, err := s.Resell([]Resale{again, again}); !errors.As(err, &gone) || gone.Gone != 2 || gone.Of != 4 || !gone.Sold {
		t.Fatalf("erro = %v", err)
	}
	if _, err := s.Resell([]Resale{{LotID: "x", Sale: Sale{Qty: 1}}}); !errors.As(err, &gone) || gone.Sold {
		t.Fatalf("erro = %v", err)
	}
	if got := sumOf(t, s); got != before {
		t.Fatalf("a recusa mexeu no estoque: %+v", got)
	}
	// O último par vende o lote inteiro.
	if sold, err = s.Resell([]Resale{again}); err != nil || sold[0].ID != lot.ID || sold[0].Qty != 2 {
		t.Fatalf("venda = %+v, %v", sold, err)
	}
}
