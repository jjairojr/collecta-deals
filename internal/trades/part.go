package trades

import (
	"fmt"
	"time"
)

// Part is how many units of a site sale come back.
type Part struct {
	SaleID string
	Qty    int
}

// UnsellParts puts units of site sales back in stock, all in one write. What stays
// sold keeps its id and the rest of the price and freight, so the sum never changes.
// In each Unsold, Sale is only the part that came back, under the id of its sale.
func (s *Store) UnsellParts(parts []Part) ([]Unsold, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return nil, err
	}
	now := time.Now()
	out := make([]Unsold, 0, len(parts))
	for _, p := range parts {
		at := indexOf(all, p.SaleID)
		if at < 0 {
			return nil, ErrNotFound
		}
		if all[at].Status != "sold" {
			return nil, ErrNotSold
		}
		held := max(all[at].Qty, 1)
		if p.Qty < 1 || p.Qty > held {
			return nil, fmt.Errorf("a venda tem %d e a devolução pede %d", held, p.Qty)
		}
		piece := all[at]
		piece.Qty = p.Qty
		if p.Qty < held {
			all, at = splitSale(all, at, p.Qty, now)
			piece = all[at]
			piece.ID = p.SaleID
		}
		var restored Trade
		all, restored = unsellAt(all, at, now)
		out = append(out, Unsold{Sale: piece, Restored: restored})
	}
	if err := s.persist(all); err != nil {
		return nil, err
	}
	return out, nil
}

// splitSale takes qty units out of the sale at i, as another sale. It returns where
// the new one is.
func splitSale(all []Trade, i, qty int, now time.Time) ([]Trade, int) {
	sale := &all[i]
	share := func(v float64) float64 { return round2(v * float64(qty) / float64(sale.Qty)) }
	piece := *sale
	piece.ID = newID()
	piece.Qty = qty
	piece.SellPrice = share(sale.SellPrice)
	piece.ShippingBRL = share(sale.ShippingBRL)
	piece.OrderShippingBRL = share(sale.OrderShippingBRL)
	if originOf(all, *sale) < 0 {
		// The piece becomes the lot. What comes back later joins it.
		sale.SplitFrom = piece.ID
	}
	sale.Qty -= qty
	sale.SellPrice = round2(sale.SellPrice - piece.SellPrice)
	sale.ShippingBRL = round2(sale.ShippingBRL - piece.ShippingBRL)
	sale.OrderShippingBRL = round2(sale.OrderShippingBRL - piece.OrderShippingBRL)
	sale.UpdatedAt = now
	return append(all, piece), len(all)
}

// Resale sells units of a lot again, as they were before they came back.
type Resale struct {
	LotID string
	Sale  Sale
}

// GoneError refuses a Resale whose units left the lot.
type GoneError struct {
	Gone int
	Of   int
	// Sold says they were sold. False: the lot was merged or deleted.
	Sold bool
}

func (e *GoneError) Error() string {
	return fmt.Sprintf("%d of %d units left the lot", e.Gone, e.Of)
}

// Resell sells all of them in one write, or none.
func (s *Store) Resell(resales []Resale) ([]Trade, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return nil, err
	}
	need := make(map[string]int, len(resales))
	for _, r := range resales {
		need[r.LotID] += r.Sale.Qty
	}
	gone := &GoneError{}
	for id, qty := range need {
		held, at := 0, indexOf(all, id)
		if at >= 0 && all[at].Status != "sold" {
			held = max(all[at].Qty, 1)
		}
		gone.Of += qty
		if held < qty {
			gone.Gone += qty - held
			gone.Sold = gone.Sold || at >= 0
		}
	}
	if gone.Gone > 0 {
		return nil, gone
	}
	now := time.Now()
	out := make([]Trade, 0, len(resales))
	for _, r := range resales {
		var sold Trade
		all, sold = sellAt(all, indexOf(all, r.LotID), r.Sale, now)
		out = append(out, sold)
	}
	if err := s.persist(all); err != nil {
		return nil, err
	}
	return out, nil
}

// ReturnsAlone says that the sale comes back as a lot of its own, with the price it had:
// the lot it came from is gone.
func ReturnsAlone(all []Trade, sale Trade) bool {
	return originOf(all, sale) < 0
}

func indexOf(all []Trade, id string) int {
	for i := range all {
		if all[i].ID == id {
			return i
		}
	}
	return -1
}
