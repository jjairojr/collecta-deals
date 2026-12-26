package trades

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"math"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"opdeals/internal/logx"
)

var ErrNotFound = errors.New("trade not found")

var ErrAlreadySold = errors.New("trade already sold")

var ErrNotSold = errors.New("trade is not sold")

var ErrSiteSale = errors.New("venda do site: desfaça pelo pedido em Pedidos")

type Store struct {
	path string
	mu   sync.RWMutex
	log  *logx.Logger

	// cache guarda a última leitura do arquivo, para cada lista não ler e decodificar
	// o arquivo inteiro de novo (G1234). Vale enquanto o arquivo tiver a mesma data e o
	// mesmo tamanho; a gravação daqui apaga o cache, e uma troca do arquivo por fora
	// muda a data. Quem lê recebe uma cópia, então mexer nela não muda o cache.
	cacheMu sync.Mutex
	cache   []Trade
	cacheAt fileStamp
	cacheOK bool
}

// fileStamp identifica uma versão do arquivo pela data de modificação e pelo tamanho.
type fileStamp struct {
	mod  int64
	size int64
}

func NewStore(path string, log *logx.Logger) *Store {
	return &Store{path: path, log: log}
}

func (s *Store) load() ([]Trade, error) {
	info, err := os.Stat(s.path)
	if err != nil {
		s.dropCache()
		if os.IsNotExist(err) {
			return []Trade{}, nil
		}
		return nil, err
	}
	// A data vem antes da leitura: se o arquivo mudar no meio, o cache fica com uma
	// data mais velha que o conteúdo e a próxima leitura lê de novo.
	stamp := fileStamp{mod: info.ModTime().UnixNano(), size: info.Size()}
	s.cacheMu.Lock()
	if s.cacheOK && s.cacheAt == stamp {
		out := cloneTrades(s.cache)
		s.cacheMu.Unlock()
		return out, nil
	}
	s.cacheMu.Unlock()
	body, err := os.ReadFile(s.path)
	if err != nil {
		if os.IsNotExist(err) {
			return []Trade{}, nil
		}
		return nil, err
	}
	var out []Trade
	if err := json.Unmarshal(body, &out); err != nil {
		return nil, err
	}
	s.cacheMu.Lock()
	s.cache, s.cacheAt, s.cacheOK = cloneTrades(out), stamp, true
	s.cacheMu.Unlock()
	return out, nil
}

func (s *Store) dropCache() {
	s.cacheMu.Lock()
	s.cache, s.cacheOK = nil, false
	s.cacheMu.Unlock()
}

// cloneTrades copia a lista e as listas de dentro de cada item (Photos e
// FormerSlugs), para quem recebe poder mexer sem tocar no cache.
func cloneTrades(all []Trade) []Trade {
	if all == nil {
		return nil
	}
	out := make([]Trade, len(all))
	copy(out, all)
	for i := range out {
		out[i].Photos = slices.Clone(out[i].Photos)
		out[i].FormerSlugs = slices.Clone(out[i].FormerSlugs)
	}
	return out
}

func (s *Store) persist(all []Trade) error {
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	body, err := json.MarshalIndent(all, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, body, 0o644); err != nil {
		return err
	}
	// Apaga antes de trocar o arquivo: mesmo se a troca falhar, a próxima leitura vai ao disco.
	s.dropCache()
	return os.Rename(tmp, s.path)
}

func (s *Store) List() ([]Trade, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	all, err := s.load()
	if err != nil {
		return nil, err
	}
	sort.SliceStable(all, func(i, j int) bool {
		return all[i].CreatedAt.After(all[j].CreatedAt)
	})
	return all, nil
}

func (s *Store) Add(t Trade) (Trade, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return Trade{}, err
	}
	now := time.Now()
	t.ID = newID()
	t.CreatedAt = now
	t.UpdatedAt = now
	t.DeliveredAt = time.Time{}
	t.DeliveredUndated = false
	t.SiteChangedAt = time.Time{}
	t.FormerSlugs = nil
	if t.Delivered {
		t.DeliveredAt = now
	}
	if t.Status == "" {
		t.Status = "holding"
	}
	if t.Qty <= 0 {
		t.Qty = 1
	}
	if t.Slug == "" {
		t.Slug = SlugBase(t)
	}
	all = append(all, t)
	if err := s.persist(all); err != nil {
		return Trade{}, err
	}
	return t, nil
}

// Take removes every trade matching pred and returns them unchanged, so records
// can move to another ledger keeping their ids, timestamps and listing state.
func (s *Store) Take(pred func(Trade) bool) ([]Trade, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return nil, err
	}
	taken := make([]Trade, 0)
	kept := make([]Trade, 0, len(all))
	for _, t := range all {
		if pred(t) {
			taken = append(taken, t)
			continue
		}
		kept = append(kept, t)
	}
	if len(taken) == 0 {
		return nil, nil
	}
	if err := s.persist(kept); err != nil {
		return nil, err
	}
	return taken, nil
}

// Append writes trades exactly as given — the counterpart of Take when moving
// records between ledgers. Add is what creates a new trade.
func (s *Store) Append(ts []Trade) error {
	if len(ts) == 0 {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return err
	}
	return s.persist(append(all, ts...))
}

func (s *Store) Update(id string, mut func(*Trade)) (Trade, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return Trade{}, err
	}
	for i := range all {
		if all[i].ID == id {
			slug := all[i].Slug
			if slug == "" {
				slug = SlugBase(all[i])
			}
			before := all[i]
			mut(&all[i])
			now := time.Now()
			all[i].ID = id
			all[i].Slug = slug
			all[i].UpdatedAt = now
			all[i].DeliveredAt, all[i].DeliveredUndated = deliveredAt(before, all[i].Delivered, now)
			if all[i].Qty <= 0 {
				all[i].Qty = 1
			}
			stampSite(before, &all[i], now)
			if err := s.persist(all); err != nil {
				return Trade{}, err
			}
			return all[i], nil
		}
	}
	return Trade{}, ErrNotFound
}

// Marked é o que MarkDelivered fez: os lotes escolhidos como ficaram, quantos
// viraram entregues agora e quantos ficaram de fora por quantidade zero.
type Marked struct {
	Lots    []Trade
	Marked  int
	Skipped int
}

// MarkDelivered marca como entregues os lotes escolhidos, numa gravação só
// (lote 178). Só marca, nunca desmarca, e segue a data do G578: lote que já
// tem data fica com ela, e lote entregue antes do campo existir segue sem
// data. Lote com quantidade zero não muda. Nenhum outro campo muda, nem
// UpdatedAt.
func (s *Store) MarkDelivered(pick func(Trade) bool) (Marked, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return Marked{}, err
	}
	now := time.Now()
	var out Marked
	for i := range all {
		if !pick(all[i]) {
			continue
		}
		if all[i].Qty <= 0 {
			out.Skipped++
			continue
		}
		if !all[i].Delivered {
			before := all[i]
			all[i].Delivered = true
			all[i].DeliveredAt, all[i].DeliveredUndated = deliveredAt(before, true, now)
			out.Marked++
		}
		out.Lots = append(out.Lots, all[i])
	}
	if out.Marked > 0 {
		if err := s.persist(all); err != nil {
			return Marked{}, err
		}
	}
	return out, nil
}

// deliveredAt decide a data de entrega depois de uma edição. Só o servidor
// escreve os campos: o que vier no corpo da edição é ignorado. A data é a da
// primeira entrega (trava do G578): desmarcar e marcar de novo não faz um lote
// antigo virar novidade.
func deliveredAt(before Trade, delivered bool, now time.Time) (time.Time, bool) {
	switch {
	case !before.DeliveredAt.IsZero():
		return before.DeliveredAt, false
	case before.DeliveredUndated || before.Delivered:
		// Entregue antes do campo existir: segue sem data, e o lote
		// desmarcado guarda que já foi entregue.
		return time.Time{}, !delivered
	case delivered:
		return now, false
	default:
		return time.Time{}, false
	}
}

// Listing is the storefront state for one holding: its per-unit asking price and
// whether it is shown on the public catalog.
type Listing struct {
	AskBRL    float64
	Listed    bool
	ImageURL  string
	Featured  bool
	CardBRL   *float64
	ShipsFrom *string
}

// SetListings applies storefront listing state to many trades in a single
// load/persist cycle. Unknown ids are ignored; returns the count updated.
func (s *Store) SetListings(updates map[string]Listing) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return 0, err
	}
	now := time.Now()
	n := 0
	for i := range all {
		u, ok := updates[all[i].ID]
		if !ok {
			continue
		}
		before := all[i]
		all[i].AskBRL = u.AskBRL
		all[i].Listed = u.Listed
		all[i].ImageURL = u.ImageURL
		all[i].Featured = u.Featured
		if u.CardBRL != nil {
			all[i].CardBRL = *u.CardBRL
		}
		if u.ShipsFrom != nil {
			all[i].ShipsFrom = *u.ShipsFrom
		}
		all[i].UpdatedAt = now
		stampSite(before, &all[i], now)
		n++
	}
	if n == 0 {
		return 0, nil
	}
	if err := s.persist(all); err != nil {
		return 0, err
	}
	return n, nil
}

// LigaState is what a holding looks like on the LigaMagic store: whether it is
// registered there and, if so, the quantity and unit price actually sent.
type LigaState struct {
	Listed   bool
	Qty      int
	PriceBRL float64
}

// SetLigaState records LigaMagic registration state for many trades in a single
// load/persist cycle. Unknown ids are ignored; returns the count updated.
//
// Deliberately separate from SetListings: that one owns the public storefront
// fields and would overwrite price and visibility, so folding the Liga flag into
// it would let a flag toggle clobber a price.
func (s *Store) SetLigaState(updates map[string]LigaState) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return 0, err
	}
	now := time.Now()
	n := 0
	for i := range all {
		u, ok := updates[all[i].ID]
		if !ok {
			continue
		}
		all[i].LigaListed = u.Listed
		if u.Listed {
			all[i].LigaQty = u.Qty
			all[i].LigaPriceBRL = u.PriceBRL
			all[i].LigaAt = now
		} else {
			all[i].LigaQty = 0
			all[i].LigaPriceBRL = 0
			all[i].LigaAt = time.Time{}
		}
		all[i].UpdatedAt = now
		n++
	}
	if n == 0 {
		return 0, nil
	}
	if err := s.persist(all); err != nil {
		return 0, err
	}
	return n, nil
}

func (s *Store) SetOrderShipping(shares map[string]float64) (int, error) {
	if len(shares) == 0 {
		return 0, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return 0, err
	}
	n := 0
	for i := range all {
		v, ok := shares[all[i].ID]
		if !ok || all[i].OrderShippingBRL == v {
			continue
		}
		all[i].OrderShippingBRL = v
		n++
	}
	if n == 0 {
		return 0, nil
	}
	if err := s.persist(all); err != nil {
		return 0, err
	}
	return n, nil
}

type Sale struct {
	Qty          int
	SellPrice    float64
	SellCurrency string
	SellDate     string
	Buyer        string
	Channel      string
	WriteOff     string
}

func (s *Store) Sell(id string, sale Sale) (Trade, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return Trade{}, err
	}
	for i := range all {
		if all[i].ID != id {
			continue
		}
		if all[i].Status == "sold" {
			return Trade{}, ErrAlreadySold
		}
		all, sold := sellAt(all, i, sale, time.Now())
		if err := s.persist(all); err != nil {
			return Trade{}, err
		}
		return sold, nil
	}
	return Trade{}, ErrNotFound
}

// sellAt sells from the holding at i, splitting it when units remain.
func sellAt(all []Trade, i int, sale Sale, now time.Time) ([]Trade, Trade) {
	orig := &all[i]
	if orig.Qty <= 0 {
		orig.Qty = 1
	}
	before := *orig
	if sale.Qty <= 0 || sale.Qty >= orig.Qty {
		orig.Status = "sold"
		orig.SellPrice = sale.SellPrice
		orig.SellCurrency = sale.SellCurrency
		orig.SellDate = sale.SellDate
		orig.Buyer = sale.Buyer
		orig.Channel = sale.Channel
		orig.WriteOff = sale.WriteOff
		orig.UpdatedAt = now
		stampSite(before, orig, now)
		return all, *orig
	}
	sold := *orig
	sold.ID = newID()
	sold.Qty = sale.Qty
	sold.ShippingBRL = round2(orig.ShippingBRL * float64(sale.Qty) / float64(orig.Qty))
	sold.OrderShippingBRL = round2(orig.OrderShippingBRL * float64(sale.Qty) / float64(orig.Qty))
	sold.Status = "sold"
	sold.SellPrice = sale.SellPrice
	sold.SellCurrency = sale.SellCurrency
	sold.SellDate = sale.SellDate
	sold.Buyer = sale.Buyer
	sold.Channel = sale.Channel
	sold.WriteOff = sale.WriteOff
	sold.SplitFrom = orig.ID
	sold.UpdatedAt = now
	stampSite(before, &sold, now)
	orig.Qty -= sale.Qty
	orig.ShippingBRL = round2(orig.ShippingBRL - sold.ShippingBRL)
	orig.OrderShippingBRL = round2(orig.OrderShippingBRL - sold.OrderShippingBRL)
	orig.UpdatedAt = now
	stampSite(before, orig, now)
	return append(all, sold), sold
}

type Unsold struct {
	Sale     Trade
	Restored Trade
}

func (s *Store) Unsell(id string) (Unsold, error) {
	return s.unsell(id, false)
}

func (s *Store) UnsellSiteSale(id string) (Unsold, error) {
	return s.unsell(id, true)
}

func (s *Store) unsell(id string, allowSite bool) (Unsold, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return Unsold{}, err
	}
	at := -1
	for i := range all {
		if all[i].ID == id {
			at = i
			break
		}
	}
	if at < 0 {
		return Unsold{}, ErrNotFound
	}
	sale := all[at]
	if sale.Status != "sold" {
		return Unsold{}, ErrNotSold
	}
	if ChannelOf(sale) == ChannelSite && !allowSite {
		return Unsold{}, ErrSiteSale
	}
	out, restored := unsellAt(all, at, time.Now())
	if err := s.persist(out); err != nil {
		return Unsold{}, err
	}
	return Unsold{Sale: sale, Restored: restored}, nil
}

// unsellAt puts the sale at i back in the lot it was split from, or turns it into a
// lot of its own when that one is gone.
func unsellAt(all []Trade, at int, now time.Time) ([]Trade, Trade) {
	sale := all[at]
	back := sale
	back.Status = "holding"
	back.SellPrice = 0
	back.SellCurrency = ""
	back.SellDate = ""
	back.Buyer = ""
	back.Channel = ""
	back.WriteOff = ""
	back.SemLastro = false
	back.SplitFrom = ""
	back.UpdatedAt = now
	if back.Qty <= 0 {
		back.Qty = 1
	}
	stampSite(sale, &back, now)

	origin := originOf(all, sale)
	if origin < 0 {
		all[at] = back
		return all, back
	}
	o := &all[origin]
	before := *o
	qty := o.Qty + back.Qty
	o.BuyBRL = round2((float64(o.Qty)*o.BuyBRL + float64(back.Qty)*back.BuyBRL) / float64(qty))
	o.Qty = qty
	o.ShippingBRL = round2(o.ShippingBRL + back.ShippingBRL)
	o.OrderShippingBRL = round2(o.OrderShippingBRL + back.OrderShippingBRL)
	o.UpdatedAt = now
	stampSite(before, o, now)
	restored := *o
	return append(all[:at:at], all[at+1:]...), restored
}

func originOf(all []Trade, sale Trade) int {
	if sale.SplitFrom == "" {
		return -1
	}
	for i := range all {
		if all[i].ID == sale.SplitFrom && all[i].Status != "sold" {
			return i
		}
	}
	return -1
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}

// Merge collapses two or more holdings into a single record. Quantity and
// shipping are summed; the per-unit buy price becomes the quantity-weighted
// average, so the combined cost basis equals the sum of the originals (portfolio
// P&L is unchanged). The oldest selected holding is the primary: it keeps its id
// (so its asking price, listed flag and any references survive) along with its
// card identity, store, price and listed state. The buy date becomes the
// earliest, notes are concatenated, and the lot counts as delivered only when
// every part was. Sold trades cannot be merged.
func (s *Store) Merge(ids []string) (Trade, error) {
	return s.MergeKeepingSlugs(ids, nil)
}

// MergeKeepingSlugs junta como Merge e, com slugOf, o lote que fica guarda em
// FormerSlugs os endereços públicos dos lotes que somem, na mesma gravação
// (G1241): o slug de cada um e os antigos que ele já tinha. Slug igual ao do lote
// que fica não entra. slugOf dá o slug público (com o jogo), que o Store não sabe.
func (s *Store) MergeKeepingSlugs(ids []string, slugOf func(Trade) string) (Trade, error) {
	if len(ids) < 2 {
		return Trade{}, errors.New("select at least two holdings to merge")
	}
	want := make(map[string]bool, len(ids))
	for _, id := range ids {
		want[id] = true
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return Trade{}, err
	}
	parts := make([]Trade, 0, len(ids))
	for _, t := range all {
		if !want[t.ID] {
			continue
		}
		if t.Status == "sold" {
			return Trade{}, errors.New("cannot merge a sold trade")
		}
		parts = append(parts, t)
	}
	if len(parts) != len(want) {
		return Trade{}, ErrNotFound
	}

	primary := parts[0]
	for _, t := range parts[1:] {
		if t.CreatedAt.Before(primary.CreatedAt) {
			primary = t
		}
	}

	merged := primary
	totalQty := 0
	weightedBuy := 0.0
	shipping := 0.0
	orderShipping := 0.0
	delivered := true
	var firstDelivered time.Time
	legacyDelivered := false
	notes := make([]string, 0, len(parts))
	seenNotes := make(map[string]bool, len(parts))
	for _, t := range parts {
		qty := t.Qty
		if qty <= 0 {
			qty = 1
		}
		totalQty += qty
		weightedBuy += float64(qty) * t.BuyBRL
		shipping += t.ShippingBRL
		orderShipping += t.OrderShippingBRL
		if !t.Delivered {
			delivered = false
		}
		// Vale a primeira entrega de qualquer parte, mesmo desmarcada
		// (trava do G578). Parte entregue sem data conta como antiga.
		switch {
		case !t.DeliveredAt.IsZero():
			if firstDelivered.IsZero() || t.DeliveredAt.Before(firstDelivered) {
				firstDelivered = t.DeliveredAt
			}
		case t.Delivered || t.DeliveredUndated:
			legacyDelivered = true
		}
		if t.BuyDate != "" && (merged.BuyDate == "" || t.BuyDate < merged.BuyDate) {
			merged.BuyDate = t.BuyDate
		}
		if n := t.Notes; n != "" && !seenNotes[n] {
			seenNotes[n] = true
			notes = append(notes, n)
		}
		if t.ID != primary.ID {
			merged.Photos = append(merged.Photos, t.Photos...)
		}
	}
	if merged.ImageURL == "" && len(merged.Photos) > 0 {
		merged.ImageURL = merged.Photos[0]
	}

	merged.ID = primary.ID
	merged.Qty = totalQty
	merged.BuyBRL = round2(weightedBuy / float64(totalQty))
	merged.ShippingBRL = round2(shipping)
	merged.OrderShippingBRL = round2(orderShipping)
	merged.Delivered = delivered
	// Fica a entrega mais antiga; parte entregue sem data conta como antiga.
	merged.DeliveredAt = firstDelivered
	merged.DeliveredUndated = false
	if legacyDelivered {
		merged.DeliveredAt = time.Time{}
		merged.DeliveredUndated = !delivered
	}
	merged.CreatedAt = primary.CreatedAt
	merged.UpdatedAt = time.Now()
	if len(notes) > 0 {
		merged.Notes = strings.Join(notes, "; ")
	}
	stampSite(primary, &merged, merged.UpdatedAt)
	if slugOf != nil {
		var gone []string
		for _, t := range parts {
			if t.ID != primary.ID {
				gone = append(append(gone, t.FormerSlugs...), slugOf(t))
			}
		}
		merged.FormerSlugs = WithFormerSlugs(primary.FormerSlugs, slugOf(merged), gone...)
	}

	out := make([]Trade, 0, len(all)-len(parts)+1)
	for _, t := range all {
		if t.ID == primary.ID {
			out = append(out, merged)
			continue
		}
		if want[t.ID] {
			continue
		}
		out = append(out, t)
	}
	if err := s.persist(out); err != nil {
		return Trade{}, err
	}
	return merged, nil
}

func (s *Store) Delete(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	all, err := s.load()
	if err != nil {
		return err
	}
	out := all[:0]
	found := false
	for _, t := range all {
		if t.ID == id {
			found = true
			continue
		}
		out = append(out, t)
	}
	if !found {
		return ErrNotFound
	}
	return s.persist(out)
}

func newID() string {
	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		return hex.EncodeToString([]byte(time.Now().Format("150405.000000")))
	}
	return hex.EncodeToString(b[:])
}
