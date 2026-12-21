package api

import (
	"context"
	"encoding/json"
	"math"
	"net/http"
	"strconv"
	"sync"
	"time"

	"opdeals/internal/shipping"
)

// Lote 294: a cotação de frete tem cache de 10 minutos e limite por IP, para a
// cota do Melhor Envio não acabar com robô nem com teste em laço. Tudo na memória:
// o servidor roda numa instância só.
const (
	quoteCacheTTL     = 10 * time.Minute
	quoteCacheMax     = 5000 // cotações guardadas; cheio, a nova não entra
	quotesPerMinute   = 30
	quotesPerHour     = 300
	quoteLimitMaxIPs  = 10000 // IPs contados; cheio, IP novo passa sem contar
	quoteBlockedError = "muitas_cotacoes"
)

// quoteGuard guarda as cotações da transportadora e conta as cotações por IP.
// nil desliga os dois (os testes antigos do checkout usam o Server sem ele).
type quoteGuard struct {
	mu    sync.Mutex
	now   func() time.Time
	log   func(format string, args ...any)
	cache map[string]cachedQuote
	ips   map[string]*quoteWindows

	// Contagem da hora, que vai ao log sem CEP e sem IP.
	hourStart time.Time
	fresh     int
	hits      int
	blocked   int
}

type cachedQuote struct {
	services []shipping.Service
	expires  time.Time
}

type quoteWindows struct {
	minute, hour draftCount
}

func newQuoteGuard(log func(format string, args ...any)) *quoteGuard {
	return &quoteGuard{log: log}
}

func (g *quoteGuard) clock() time.Time {
	if g.now != nil {
		return g.now()
	}
	return time.Now()
}

// init cria os mapas e, virada a hora, manda a contagem ao log e zera. Com g.mu.
func (g *quoteGuard) init(now time.Time) {
	if g.cache == nil {
		g.cache = map[string]cachedQuote{}
		g.ips = map[string]*quoteWindows{}
		g.hourStart = now
	}
	if now.Sub(g.hourStart) < time.Hour {
		return
	}
	if (g.fresh > 0 || g.hits > 0 || g.blocked > 0) && g.log != nil {
		g.log("frete na última hora: %d cotações novas, %d do cache, %d recusadas (429)", g.fresh, g.hits, g.blocked)
	}
	g.fresh, g.hits, g.blocked = 0, 0, 0
	g.hourStart = now
}

// allow conta uma cotação do IP. Passou do limite: false e quantos segundos
// faltam para a janela que travou abrir de novo. A recusada não conta.
func (g *quoteGuard) allow(ip string) (bool, int) {
	g.mu.Lock()
	defer g.mu.Unlock()
	now := g.clock()
	g.init(now)
	w, ok := g.ips[ip]
	if !ok {
		if len(g.ips) >= quoteLimitMaxIPs {
			g.pruneIPs(now)
		}
		if len(g.ips) >= quoteLimitMaxIPs {
			return true, 0
		}
		w = &quoteWindows{}
		g.ips[ip] = w
	}
	if now.Sub(w.minute.start) >= time.Minute {
		w.minute = draftCount{start: now}
	}
	if now.Sub(w.hour.start) >= time.Hour {
		w.hour = draftCount{start: now}
	}
	wait := time.Duration(0)
	if w.minute.n >= quotesPerMinute {
		wait = w.minute.start.Add(time.Minute).Sub(now)
	}
	if w.hour.n >= quotesPerHour {
		if left := w.hour.start.Add(time.Hour).Sub(now); left > wait {
			wait = left
		}
	}
	if wait > 0 {
		g.blocked++
		return false, int(math.Ceil(wait.Seconds()))
	}
	w.minute.n++
	w.hour.n++
	return true, 0
}

func (g *quoteGuard) pruneIPs(now time.Time) {
	for ip, w := range g.ips {
		if now.Sub(w.hour.start) >= time.Hour {
			delete(g.ips, ip)
		}
	}
}

// quote devolve a cotação guardada da mesma origem, destino e pacote, ou pede uma
// nova à transportadora. Só guarda a que veio sem erro: falha da transportadora e
// CEP recusado sempre perguntam de novo. Devolve cópia, porque o frete grátis
// mexe na lista.
func (g *quoteGuard) quote(ctx context.Context, q shipping.Quoter, fromCEP, toCEP string, products []shipping.Product) ([]shipping.Service, error) {
	key := quoteKey(fromCEP, toCEP, products)
	g.mu.Lock()
	now := g.clock()
	g.init(now)
	if c, ok := g.cache[key]; ok && now.Before(c.expires) {
		g.hits++
		g.mu.Unlock()
		return append([]shipping.Service(nil), c.services...), nil
	}
	g.mu.Unlock()

	services, err := q.Quote(ctx, fromCEP, toCEP, products)

	g.mu.Lock()
	defer g.mu.Unlock()
	now = g.clock()
	g.init(now)
	g.fresh++
	if err != nil {
		return services, err
	}
	if len(g.cache) >= quoteCacheMax {
		for k, c := range g.cache {
			if !now.Before(c.expires) {
				delete(g.cache, k)
			}
		}
	}
	if len(g.cache) < quoteCacheMax {
		g.cache[key] = cachedQuote{services: append([]shipping.Service(nil), services...), expires: now.Add(quoteCacheTTL)}
	}
	return services, nil
}

// quoteKey junta origem, destino e o pacote inteiro (itens, quantidades, medidas e
// valor segurado, que muda com a forma de pagamento). A conta não entra: o cofre
// entra na resposta depois, fora do cache.
func quoteKey(fromCEP, toCEP string, products []shipping.Product) string {
	raw, _ := json.Marshal(products)
	return fromCEP + "|" + toCEP + "|" + string(raw)
}

// quoteFromCarrier pergunta à transportadora, pelo cache quando ele está ligado.
func (s *Server) quoteFromCarrier(ctx context.Context, toCEP string, products []shipping.Product) ([]shipping.Service, error) {
	if s.quotes == nil {
		return s.Checkout.Quoter.Quote(ctx, s.Checkout.FromCEP, toCEP, products)
	}
	return s.quotes.quote(ctx, s.Checkout.Quoter, s.Checkout.FromCEP, toCEP, products)
}

// allowQuote conta a cotação do IP do comprador (draftIP: o X-Buyer-IP que o
// servidor do site manda, aceito só com o token da vitrine; sem ele, o IP da
// conexão). Passou do limite: responde 429 com Retry-After e devolve false.
func (s *Server) allowQuote(w http.ResponseWriter, r *http.Request) bool {
	if s.quotes == nil {
		return true
	}
	ok, retry := s.quotes.allow(draftIP(r))
	if ok {
		return true
	}
	w.Header().Set("Retry-After", strconv.Itoa(retry))
	writeError(w, http.StatusTooManyRequests, map[string]any{"error": quoteBlockedError})
	return false
}
