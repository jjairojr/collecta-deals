package orders

import (
	"fmt"
	"testing"
	"time"

	"opdeals/internal/packs"
	"opdeals/internal/trades"
)

// G705: a unidade de dentro da embalagem fechada fica para o fim, mesmo empatada na data.
func TestAllocateTakesLooseUnitsBeforeClosedPacks(t *testing.T) {
	at := func(id, buyDate string, created int) trades.Trade {
		u := holding(id, buyDate, 1, 100)
		u.CreatedAt = time.Unix(int64(created), 0)
		return u
	}
	inside := at(packs.VirtualPrefix+"case", "", 1)
	for _, c := range []struct {
		name  string
		loose []trades.Trade
		want  []string
	}{
		{"soltas sem data, cadastradas depois", []trades.Trade{at("b", "", 3), at("a", "", 2)}, []string{"a", "b"}},
		{"uma com data e outra sem", []trades.Trade{at("sem", "", 2), at("com", "2026-10-07", 3)}, []string{"com", "sem"}},
		{"todas com data", []trades.Trade{at("nova", "2026-10-08", 2), at("velha", "2026-10-07", 3)}, []string{"velha", "nova"}},
	} {
		for n := 1; n <= 3; n++ {
			picks, ok := Allocate(append([]trades.Trade{inside}, c.loose...), n)
			want := append(append([]string(nil), c.want...), inside.ID)[:n]
			got := []string{}
			for _, p := range picks {
				got = append(got, p.TradeID)
			}
			if !ok || fmt.Sprint(got) != fmt.Sprint(want) {
				t.Errorf("%s, %d unidades: saiu %v, quero %v", c.name, n, got, want)
			}
		}
	}
}
