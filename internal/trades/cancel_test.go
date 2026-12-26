package trades

import (
	"errors"
	"os"
	"strings"
	"sync"
	"testing"
	"unicode/utf8"
)

func cancelSetup(t *testing.T) (*Store, Trade, Trade) {
	t.Helper()
	s := newTestStore(t)
	base := seed(t, s, 4, 100, 40)
	sold, err := s.Sell(base.ID, Sale{Qty: 1, SellPrice: 150, SellCurrency: "BRL", SellDate: "2026-12-26", Buyer: "Fulano", Channel: ChannelBalcao})
	if err != nil {
		t.Fatal(err)
	}
	return s, base, sold
}

func byID(t *testing.T, s *Store) map[string]Trade {
	t.Helper()
	all, err := s.List()
	if err != nil {
		t.Fatal(err)
	}
	out := map[string]Trade{}
	for _, tr := range all {
		out[tr.ID] = tr
	}
	return out
}

func TestCancelRestockReturnsUnitsAndRecords(t *testing.T) {
	s, base, sold := cancelSetup(t)
	res, err := s.Cancel(sold.ID, CancelInput{Option: CancelRestock, Reason: "cliente desistiu", By: "Ana"})
	if err != nil {
		t.Fatal(err)
	}
	if res.Already || res.Restored.ID != base.ID || res.Restored.Qty != 4 {
		t.Fatalf("res = %+v", res)
	}
	got := byID(t, s)
	if len(got) != 1 || got[base.ID].Qty != 4 || got[base.ID].ShippingBRL != 40 || got[base.ID].Status != "holding" {
		t.Fatalf("ledger = %+v", got)
	}
	recs, err := s.Cancellations()
	if err != nil || len(recs) != 1 {
		t.Fatalf("records = %+v, %v", recs, err)
	}
	c := recs[0]
	if c.SaleID != sold.ID || c.Option != CancelRestock || c.Reason != "cliente desistiu" || c.By != "Ana" || c.At.IsZero() ||
		c.Sale.SellPrice != 150 || c.Sale.Channel != ChannelBalcao || c.RestoredID != base.ID {
		t.Fatalf("record = %+v", c)
	}
}

func TestCancelDuplicateKeepsStock(t *testing.T) {
	s, base, sold := cancelSetup(t)
	res, err := s.Cancel(sold.ID, CancelInput{Option: CancelDuplicate, Reason: "lançamento duplicado"})
	if err != nil {
		t.Fatal(err)
	}
	if res.Restored.ID != "" || res.Cancellation.RestoredID != "" {
		t.Fatalf("duplicate restored something: %+v", res)
	}
	got := byID(t, s)
	if len(got) != 1 || got[base.ID].Qty != 3 {
		t.Fatalf("ledger = %+v, want origin with 3", got)
	}
}

func TestCancelTwiceTouchesStockOnce(t *testing.T) {
	s, base, sold := cancelSetup(t)
	if _, err := s.Cancel(sold.ID, CancelInput{Option: CancelRestock, Reason: "erro"}); err != nil {
		t.Fatal(err)
	}
	// O segundo pede outra opção: vale o registro de antes, sem mexer no estoque.
	res, err := s.Cancel(sold.ID, CancelInput{Option: CancelDuplicate, Reason: "outro"})
	if err != nil {
		t.Fatal(err)
	}
	if !res.Already || res.Cancellation.Option != CancelRestock {
		t.Fatalf("second = %+v", res)
	}
	if got := byID(t, s); got[base.ID].Qty != 4 {
		t.Fatalf("qty = %d, want 4", got[base.ID].Qty)
	}
	if recs, _ := s.Cancellations(); len(recs) != 1 {
		t.Fatalf("records = %d, want 1", len(recs))
	}
}

func TestCancelParallelTouchesStockOnce(t *testing.T) {
	s, base, sold := cancelSetup(t)
	const n = 16
	var wg sync.WaitGroup
	fresh := make(chan bool, n)
	for range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			res, err := s.Cancel(sold.ID, CancelInput{Option: CancelRestock, Reason: "clique duplo"})
			if err != nil {
				t.Error(err)
				return
			}
			fresh <- !res.Already
		}()
	}
	wg.Wait()
	close(fresh)
	count := 0
	for f := range fresh {
		if f {
			count++
		}
	}
	if count != 1 {
		t.Fatalf("fresh cancels = %d, want 1", count)
	}
	if got := byID(t, s); len(got) != 1 || got[base.ID].Qty != 4 {
		t.Fatalf("ledger = %+v", got)
	}
}

func TestCancelRefusesSiteHoldingAndBadInput(t *testing.T) {
	s := newTestStore(t)
	base := seed(t, s, 2, 100, 0)
	if _, err := s.Cancel(base.ID, CancelInput{Option: CancelRestock, Reason: "x"}); !errors.Is(err, ErrNotSold) {
		t.Fatalf("holding: %v", err)
	}
	sold, err := s.Sell(base.ID, Sale{Qty: 1, SellPrice: 100, Buyer: "Maria — Site #7", Channel: ChannelSite})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Cancel(sold.ID, CancelInput{Option: CancelRestock, Reason: "x"}); !errors.Is(err, ErrSiteSale) {
		t.Fatalf("site: %v", err)
	}
	if got := byID(t, s); len(got) != 2 || got[sold.ID].Status != "sold" || got[base.ID].Qty != 1 {
		t.Fatalf("site sale changed: %+v", got)
	}
	other, err := s.Sell(base.ID, Sale{SellPrice: 100, Channel: ChannelBalcao})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Cancel(other.ID, CancelInput{Option: "x", Reason: "y"}); !errors.Is(err, ErrCancelOption) {
		t.Fatalf("option: %v", err)
	}
	if _, err := s.Cancel(other.ID, CancelInput{Option: CancelRestock, Reason: "  "}); !errors.Is(err, ErrCancelReason) {
		t.Fatalf("reason: %v", err)
	}
	if _, err := s.Cancel("nope", CancelInput{Option: CancelRestock, Reason: "y"}); !errors.Is(err, ErrNotFound) {
		t.Fatalf("unknown: %v", err)
	}
	if _, err := os.Stat(s.cancelPath()); !os.IsNotExist(err) {
		t.Fatalf("refused cancels wrote the record file: %v", err)
	}
}

// Livro sem o arquivo de cancelados (todos os de hoje) lê sem erro e lista vazio.
func TestCancellationsMissingFileIsEmpty(t *testing.T) {
	s := newTestStore(t)
	recs, err := s.Cancellations()
	if err != nil || len(recs) != 0 {
		t.Fatalf("records = %+v, %v", recs, err)
	}
}

// O motivo e o nome de quem cancelou são cortados em letras, não em bytes: 200 e 60.
func TestCancelCutsReasonAndByInLetters(t *testing.T) {
	s, _, sold := cancelSetup(t)
	reason := strings.Repeat("ç", CancelReasonMax+5)
	by := strings.Repeat("é", 65)
	if _, err := s.Cancel(sold.ID, CancelInput{Option: CancelDuplicate, Reason: reason, By: by}); err != nil {
		t.Fatal(err)
	}
	recs, err := s.Cancellations()
	if err != nil || len(recs) != 1 {
		t.Fatalf("records = %+v, %v", recs, err)
	}
	if got := recs[0].Reason; got != strings.Repeat("ç", CancelReasonMax) || !utf8.ValidString(got) {
		t.Fatalf("reason = %d letters, valid %v", utf8.RuneCountInString(got), utf8.ValidString(got))
	}
	if got := recs[0].By; got != strings.Repeat("é", 60) {
		t.Fatalf("by = %d letters", utf8.RuneCountInString(got))
	}
}

// G1332: devolver uma venda sem lastro dá ErrSemLastro e não grava nada.
func TestCancelRestockRefusesSemLastro(t *testing.T) {
	s := newTestStore(t)
	sold, err := s.Add(Trade{Name: "Kuzan", Set: "SEALED", Kind: "sealed", Qty: 1, Status: "sold", SellPrice: 50, Channel: ChannelBalcao, SemLastro: true})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Cancel(sold.ID, CancelInput{Option: CancelRestock, Reason: "x"}); !errors.Is(err, ErrSemLastro) {
		t.Fatalf("sem lastro: %v", err)
	}
	if got := byID(t, s); len(got) != 1 || got[sold.ID].Status != "sold" {
		t.Fatalf("ledger = %+v", got)
	}
	if _, err := os.Stat(s.cancelPath()); !os.IsNotExist(err) {
		t.Fatalf("refused cancel wrote the record file: %v", err)
	}
	if _, err := s.Cancel(sold.ID, CancelInput{Option: CancelDuplicate, Reason: "x"}); err != nil {
		t.Fatalf("duplicada: %v", err)
	}
}
