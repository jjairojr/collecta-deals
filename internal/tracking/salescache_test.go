package tracking

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"reflect"
	"testing"
	"time"
)

// G1164: the cached table must always equal the table computed from the
// files, and the slot being captured now must always be read again.

// slotDates gives n slots, 4 a day (every 6 h), from 2026-07-01T00.
func slotDates(n int) []string {
	start := time.Date(2026, 7, 1, 0, 0, 0, 0, time.UTC)
	out := make([]string, n)
	for i := range out {
		out[i] = start.Add(time.Duration(i) * 6 * time.Hour).Format("2006-01-02T15")
	}
	return out
}

// salesDay builds one slot whose stock falls a little at every slot, so every
// interval has sales. Prices are whole reais, so sums never depend on order.
func salesDay(set, date string, i, cards int) DaySnapshot {
	d := DaySnapshot{Set: set, Date: date, CapturedAt: time.Date(2026, 7, 1, 0, 0, 0, 0, time.UTC).Add(time.Duration(i) * 6 * time.Hour)}
	for c := 0; c < cards; c++ {
		num := fmt.Sprintf("%s-%03d", set, c)
		q := 1000 - i*((c%3)+1)
		d.Cards = append(d.Cards, card(num, float64(10+c),
			pricedQty(1, "Loja A", q, float64(10+c)),
			langQty(2, "Loja B", "8", q/2, float64(12+c)),
		))
	}
	return d
}

func saveSlots(t *testing.T, st *Store, set string, dates []string, cards int) {
	t.Helper()
	for i, date := range dates {
		if err := st.SaveDay(salesDay(set, date, i, cards)); err != nil {
			t.Fatal(err)
		}
	}
}

func wantSales(t *testing.T, st *Store, set, from, to string) []SnapshotSales {
	t.Helper()
	days, err := st.LoadRange(set, from, to)
	if err != nil {
		t.Fatal(err)
	}
	return SalesBySnapshot(days)
}

func checkSame(t *testing.T, st *Store, set, from, to, when string) []SnapshotSales {
	t.Helper()
	got, err := st.SalesBySnapshotRange(context.Background(), set, from, to)
	if err != nil {
		t.Fatalf("%s: %v", when, err)
	}
	want := wantSales(t, st, set, from, to)
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("%s: cached table differs from the files (%d vs %d intervals)", when, len(got), len(want))
	}
	return got
}

func TestSalesCacheMatchesFiles(t *testing.T) {
	st := NewStore(t.TempDir(), nil)
	st.sales = newSalesCache(DefaultSalesCacheBytes)
	dates := slotDates(12)
	saveSlots(t, st, "OP-16", dates, 5)
	ranges := [][2]string{{"", ""}, {dates[3], ""}, {"", dates[7]}, {dates[2], dates[9]}, {"2026-07-02", "2026-07-02T23"}, {dates[11], ""}, {"2027-01-01", ""}}
	for round := 0; round < 2; round++ {
		for _, r := range ranges {
			checkSame(t, st, "OP-16", r[0], r[1], fmt.Sprintf("round %d range %q-%q", round, r[0], r[1]))
		}
	}
	if n, _ := st.sales.stats(); n != 10 {
		t.Errorf("kept intervals = %d, want 10 (11 intervals minus the newest)", n)
	}
	if got := checkSame(t, st, "OP-16", "", "", "first interval"); len(got) != 11 || got[0].Date != dates[11] {
		t.Errorf("table = %d intervals, first %q; want 11, newest first", len(got), got[0].Date)
	}
	if got := checkSame(t, st, "NOPE", "", "", "unknown set"); got == nil || len(got) != 0 {
		t.Errorf("unknown set = %#v, want an empty, non-nil table", got)
	}
}

func TestSalesCacheTodayAlwaysFresh(t *testing.T) {
	st := NewStore(t.TempDir(), nil)
	st.sales = newSalesCache(DefaultSalesCacheBytes)
	set := "OP-16"
	dates := slotDates(8)
	saveSlots(t, st, set, dates[:6], 4)
	checkSame(t, st, set, "", "", "first opening")

	// The slot of now is saved again with new stock, and its size and time
	// are put back as they were: only "never keep the newest" catches it.
	newest := dates[5]
	path := st.pathFor(set, newest)
	before, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	d := salesDay(set, newest, 5, 4)
	d.Cards[0].Stores[0].Quantity -= 7 // 7 more sold; same number of digits
	if err := st.SaveDay(d); err != nil {
		t.Fatal(err)
	}
	after, _ := os.Stat(path)
	if after.Size() != before.Size() {
		t.Fatalf("test setup: size changed %d -> %d", before.Size(), after.Size())
	}
	if err := os.Chtimes(path, before.ModTime(), before.ModTime()); err != nil {
		t.Fatal(err)
	}
	got := checkSame(t, st, set, "", "", "newest slot saved again")
	if got[0].Date != newest || got[0].Units != wantSales(t, st, set, "", "")[0].Units {
		t.Fatalf("newest interval not read again: %+v", got[0])
	}

	// An older slot changed on disk (a backup put back): its stamp changed,
	// so both intervals that touch it are computed again.
	old := salesDay(set, dates[2], 2, 4)
	old.Cards[1].Stores[0].Quantity -= 100
	if err := st.SaveDay(old); err != nil {
		t.Fatal(err)
	}
	future := time.Now().Add(time.Hour)
	if err := os.Chtimes(st.pathFor(set, dates[2]), future, future); err != nil {
		t.Fatal(err)
	}
	checkSame(t, st, set, "", "", "older slot changed")

	// New slots arrive (the next captures): they come in at once, and the
	// slot that was newest is now kept.
	for i := 6; i < 8; i++ {
		if err := st.SaveDay(salesDay(set, dates[i], i, 4)); err != nil {
			t.Fatal(err)
		}
		got := checkSame(t, st, set, "", "", "new slot "+dates[i])
		if got[0].Date != dates[i] {
			t.Fatalf("newest interval = %s, want %s", got[0].Date, dates[i])
		}
	}

	// A slot removed: the interval jumps over it, as LoadRange does.
	if err := os.Remove(st.pathFor(set, dates[4])); err != nil {
		t.Fatal(err)
	}
	checkSame(t, st, set, "", "", "slot removed")
}

func TestSalesCacheMemoryCap(t *testing.T) {
	st := NewStore(t.TempDir(), nil)
	set := "OP-16"
	dates := slotDates(40)
	saveSlots(t, st, set, dates, 6)
	st.sales = newSalesCache(DefaultSalesCacheBytes)

	// A cap that holds exactly the 10 intervals before the newest (the table
	// is newest first; got[0] is the newest, never kept).
	all := wantSales(t, st, set, "", "")
	var limit, smallest int64
	for i, sn := range all {
		n := salesBytes(sn)
		if i >= 1 && i <= 10 {
			limit += n
		}
		if smallest == 0 || n < smallest {
			smallest = n
		}
	}
	limit += smallest / 2
	per := smallest
	st.sales = newSalesCache(limit)

	for round := 0; round < 3; round++ {
		checkSame(t, st, set, "", "", fmt.Sprintf("capped round %d", round))
		n, used := st.sales.stats()
		if used > limit {
			t.Fatalf("round %d: cache uses %d bytes, cap %d", round, used, limit)
		}
		if n != 10 {
			t.Fatalf("round %d: kept %d intervals, want 10", round, n)
		}
	}
	// What is left is the recent days: the 10 intervals just before the newest.
	for i := 1; i < len(dates); i++ {
		k := salesKey{dir: st.dir, set: set, prev: dates[i-1], cur: dates[i]}
		_, kept := st.sales.byKey[k]
		want := i >= len(dates)-11 && i < len(dates)-1
		if kept != want {
			t.Errorf("interval %s kept=%v, want %v", dates[i], kept, want)
		}
	}
	// A cap smaller than one interval keeps nothing and still answers right.
	st.sales = newSalesCache(per / 2)
	checkSame(t, st, set, "", "", "tiny cap")
	if n, used := st.sales.stats(); n != 0 || used != 0 {
		t.Errorf("tiny cap kept %d intervals, %d bytes", n, used)
	}
}

func TestSalesCacheOneCapForAllStores(t *testing.T) {
	c := newSalesCache(1 << 20)
	a := NewStore(t.TempDir(), nil)
	b := NewStore(t.TempDir(), nil)
	a.sales, b.sales = c, c
	dates := slotDates(5)
	saveSlots(t, a, "OP-16", dates, 3)
	saveSlots(t, b, "OP-16", dates, 3)
	checkSame(t, a, "OP-16", "", "", "store a")
	checkSame(t, b, "OP-16", "", "", "store b")
	if n, _ := c.stats(); n != 6 {
		t.Errorf("kept = %d, want 3 per store (same set name, different folders)", n)
	}
}

// The server opens one store per game (6 or more), all with NewStore. They must
// fall back to the one shared cache, so the memory cap holds for all of them
// together and not once per store.
func TestSalesCacheDefaultStoresShareOneCache(t *testing.T) {
	a := NewStore(t.TempDir(), nil)
	b := NewStore(t.TempDir(), nil)
	if a.sales != nil || b.sales != nil {
		t.Fatal("NewStore gave a store its own cache; want nil (the shared one)")
	}
	before, _ := sharedSalesCache.stats()
	dates := slotDates(5)
	saveSlots(t, a, "OP-16", dates, 3)
	saveSlots(t, b, "OP-16", dates, 3)
	checkSame(t, a, "OP-16", "", "", "store a")
	checkSame(t, b, "OP-16", "", "", "store b")
	after, _ := sharedSalesCache.stats()
	if got := after - before; got != 6 {
		t.Errorf("shared cache grew by %d intervals, want 3 per store", got)
	}
}

// The shared cap is 64 MB: big enough for the whole history of every game, small
// enough for the server's memory.
func TestSalesCacheDefaultCapIs64MB(t *testing.T) {
	if DefaultSalesCacheBytes != 64<<20 {
		t.Errorf("DefaultSalesCacheBytes = %d, want 64 MB", DefaultSalesCacheBytes)
	}
	if sharedSalesCache.max != DefaultSalesCacheBytes {
		t.Errorf("shared cache cap = %d, want DefaultSalesCacheBytes", sharedSalesCache.max)
	}
}

func TestSalesCacheStopsWhenClientGivesUp(t *testing.T) {
	st := NewStore(t.TempDir(), nil)
	st.sales = newSalesCache(DefaultSalesCacheBytes)
	saveSlots(t, st, "OP-16", slotDates(6), 3)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	got, err := st.SalesBySnapshotRange(ctx, "OP-16", "", "")
	if !errors.Is(err, context.Canceled) || got != nil {
		t.Fatalf("got %d intervals, err %v; want context.Canceled", len(got), err)
	}
	if n, _ := st.sales.stats(); n != 0 {
		t.Errorf("work went on after the cancel: %d intervals kept", n)
	}
}

func TestSalesBytesTracksJSONSize(t *testing.T) {
	st := NewStore(t.TempDir(), nil)
	st.sales = newSalesCache(DefaultSalesCacheBytes)
	saveSlots(t, st, "OP-16", slotDates(3), 50)
	got, err := st.SalesBySnapshotRange(context.Background(), "OP-16", "", "")
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range got {
		body, _ := json.Marshal(s)
		est := salesBytes(s)
		if est < int64(len(body))/2 || est > int64(len(body))*2 {
			t.Errorf("estimate %d far from JSON size %d", est, len(body))
		}
	}
}
