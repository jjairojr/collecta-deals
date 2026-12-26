package tracking

import (
	"container/heap"
	"context"
	"os"
	"sync"
	"time"
)

// G1164: the panel opens the "vendas por captura" table with every set and the
// whole history, and each opening read and decoded every snapshot file again
// (12 s on the live server). The sales of one interval (prev -> cur) depend
// only on those two files, so a finished interval is kept in memory and only
// the new ones are read.
//
// Rules that keep the cache from ever serving old data:
//   - the newest interval of a set (the slot being captured now) is never kept;
//   - every kept interval remembers the size and modification time of its two
//     files, and is computed again when either changed (a slot of today that
//     was saved again, a file restored from a backup);
//   - the memory is capped: past the cap, the interval with the oldest date is
//     dropped first, so the recent days, the ones the panel shows on top, stay.

// DefaultSalesCacheBytes caps the memory of all kept intervals together, in
// bytes of the JSON they become (about the same as their size in memory).
const DefaultSalesCacheBytes = 64 << 20

var sharedSalesCache = newSalesCache(DefaultSalesCacheBytes)

type fileStamp struct {
	size int64
	mod  time.Time
}

func stampOf(fi os.FileInfo) fileStamp {
	return fileStamp{size: fi.Size(), mod: fi.ModTime()}
}

type salesKey struct {
	dir, set, prev, cur string
}

type salesEntry struct {
	key       salesKey
	prev, cur fileStamp
	sales     SnapshotSales
	bytes     int64
	heapIndex int
}

// salesHeap orders the kept intervals by date, oldest first.
type salesHeap []*salesEntry

func (h salesHeap) Len() int { return len(h) }
func (h salesHeap) Less(i, j int) bool {
	if h[i].key.cur != h[j].key.cur {
		return h[i].key.cur < h[j].key.cur
	}
	if h[i].key.set != h[j].key.set {
		return h[i].key.set < h[j].key.set
	}
	return h[i].key.dir < h[j].key.dir
}
func (h salesHeap) Swap(i, j int) {
	h[i], h[j] = h[j], h[i]
	h[i].heapIndex = i
	h[j].heapIndex = j
}
func (h *salesHeap) Push(x any) {
	e := x.(*salesEntry)
	e.heapIndex = len(*h)
	*h = append(*h, e)
}
func (h *salesHeap) Pop() any {
	old := *h
	e := old[len(old)-1]
	old[len(old)-1] = nil
	*h = old[:len(old)-1]
	e.heapIndex = -1
	return e
}

type salesCache struct {
	mu    sync.Mutex
	max   int64
	used  int64
	byKey map[salesKey]*salesEntry
	order salesHeap
}

func newSalesCache(maxBytes int64) *salesCache {
	return &salesCache{max: maxBytes, byKey: map[salesKey]*salesEntry{}}
}

func (c *salesCache) get(k salesKey, prev, cur fileStamp) (SnapshotSales, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	e := c.byKey[k]
	if e == nil {
		return SnapshotSales{}, false
	}
	if e.prev != prev || e.cur != cur {
		c.remove(e)
		return SnapshotSales{}, false
	}
	return e.sales, true
}

func (c *salesCache) put(k salesKey, prev, cur fileStamp, sales SnapshotSales) {
	size := salesBytes(sales)
	c.mu.Lock()
	defer c.mu.Unlock()
	if old := c.byKey[k]; old != nil {
		c.remove(old)
	}
	if size > c.max {
		return
	}
	e := &salesEntry{key: k, prev: prev, cur: cur, sales: sales, bytes: size}
	c.byKey[k] = e
	heap.Push(&c.order, e)
	c.used += size
	for c.used > c.max && c.order.Len() > 0 {
		c.remove(c.order[0])
	}
}

func (c *salesCache) remove(e *salesEntry) {
	if e.heapIndex >= 0 {
		heap.Remove(&c.order, e.heapIndex)
	}
	delete(c.byKey, e.key)
	c.used -= e.bytes
}

func (c *salesCache) stats() (entries int, used int64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return len(c.byKey), c.used
}

// salesBytes estimates the JSON size of one interval.
func salesBytes(s SnapshotSales) int64 {
	n := int64(160 + len(s.Date) + len(s.PrevDate))
	for _, c := range s.Cards {
		n += int64(90 + len(c.Set) + len(c.Number) + len(c.Name) + len(c.URL))
		for _, se := range c.Sellers {
			n += int64(90 + len(se.StoreName) + len(se.Language))
		}
		for _, l := range c.Languages {
			n += int64(50 + len(l.Code))
		}
	}
	return n
}

// SalesBySnapshotRange gives the same result as
// SalesBySnapshot(LoadRange(set, from, to)), reading only the snapshot files
// of the intervals it does not keep yet. It stops with ctx.Err() as soon as
// the caller gives up. The result shares memory with the cache: callers must
// not change it in place.
func (s *Store) SalesBySnapshotRange(ctx context.Context, set, from, to string) ([]SnapshotSales, error) {
	cache := s.sales
	if cache == nil {
		cache = sharedSalesCache
	}
	dates, err := s.ListDates(set)
	if err != nil {
		return nil, err
	}
	type slot struct {
		date  string
		stamp fileStamp
	}
	var slots []slot
	for _, date := range dates {
		if from != "" && date < from {
			continue
		}
		if to != "" && date > to {
			continue
		}
		fi, err := os.Stat(s.pathFor(set, date))
		if err != nil {
			if os.IsNotExist(err) {
				continue
			}
			return nil, err
		}
		slots = append(slots, slot{date: date, stamp: stampOf(fi)})
	}
	out := make([]SnapshotSales, 0, len(slots))
	var prevDay DaySnapshot
	prevDate := ""
	for i := 1; i < len(slots); i++ {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		p, c := slots[i-1], slots[i]
		k := salesKey{dir: s.dir, set: set, prev: p.date, cur: c.date}
		newest := i == len(slots)-1
		if !newest {
			if sales, ok := cache.get(k, p.stamp, c.stamp); ok {
				out = append(out, sales)
				continue
			}
		}
		if prevDate != p.date {
			d, ok, err := s.LoadDay(set, p.date)
			if err != nil {
				return nil, err
			}
			if !ok {
				continue
			}
			prevDay, prevDate = d, p.date
		}
		curDay, ok, err := s.LoadDay(set, c.date)
		if err != nil {
			return nil, err
		}
		if !ok {
			continue
		}
		sales := intervalSales(prevDay, curDay)
		if !newest {
			cache.put(k, p.stamp, c.stamp, sales)
		}
		out = append(out, sales)
		prevDay, prevDate = curDay, c.date
	}
	sortSnapshotSales(out)
	return out, nil
}
