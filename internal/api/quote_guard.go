package api

import (
	"context"
	"encoding/json"
	"sync"
	"time"

	"opdeals/internal/shipping"
)

// Lote 294: a cotação de frete tem cache de 10 minutos, para a mesma cotação
// repetida não ir de novo ao Melhor Envio. Sem limite por IP (decisão do CEO,
// G896). Tudo na memória: o servidor roda numa instância só.
const (
	quoteCacheTTL = 10 * time.Minute
	quoteCacheMax = 5000 // cotações guardadas; cheio, a nova não entra
)

// quoteGuard guarda as cotações da transportadora. nil desliga o cache (os testes
// antigos do checkout usam o Server sem ele).
type quoteGuard struct {
	mu    sync.Mutex
	now   func() time.Time
	log   func(format string, args ...any)
	cache map[string]cachedQuote

	// Contagem da hora, que vai ao log sem CEP e sem IP.
	hourStart time.Time
	fresh     int
	hits      int
}

type cachedQuote struct {
	services []shipping.Service
	expires  time.Time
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

// init cria o mapa e, virada a hora, manda a contagem ao log e zera. Com g.mu.
func (g *quoteGuard) init(now time.Time) {
	if g.cache == nil {
		g.cache = map[string]cachedQuote{}
		g.hourStart = now
	}
	if now.Sub(g.hourStart) < time.Hour {
		return
	}
	if (g.fresh > 0 || g.hits > 0) && g.log != nil {
		g.log("frete na última hora: %d cotações novas, %d do cache", g.fresh, g.hits)
	}
	g.fresh, g.hits = 0, 0
	g.hourStart = now
}

// quote devolve a cotação guardada da mesma origem, destino e pacote, ou pede uma
// nova à transportadora. Só guarda a que veio sem erro: falha da transportadora e
// CEP recusado sempre perguntam de novo. A lista com serviço em erro passageiro
// também não fica (cacheableQuoter): o serviço volta já na próxima cotação. Devolve
// cópia, porque o frete grátis mexe na lista.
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

	var services []shipping.Service
	var err error
	cacheable := true
	if cq, ok := q.(cacheableQuoter); ok {
		services, cacheable, err = cq.QuoteCacheable(ctx, fromCEP, toCEP, products)
	} else {
		services, err = q.Quote(ctx, fromCEP, toCEP, products)
	}

	g.mu.Lock()
	defer g.mu.Unlock()
	now = g.clock()
	g.init(now)
	g.fresh++
	if err != nil || !cacheable {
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

// cacheableQuoter é a transportadora que diz se a lista pode ir ao cache
// (shipping.MelhorEnvio). Quem não diz, como o mock do lab, não tem erro por
// serviço: a lista sempre pode.
type cacheableQuoter interface {
	QuoteCacheable(ctx context.Context, fromCEP, toCEP string, products []shipping.Product) ([]shipping.Service, bool, error)
}

// quoteKey junta origem, destino e o pacote inteiro (itens, quantidades, medidas e
// valor segurado, que muda com a forma de pagamento). A conta não entra: o cofre
// e o frete grátis entram na resposta depois, fora do cache.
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
