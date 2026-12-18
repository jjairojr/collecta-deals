package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"net"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"opdeals/internal/adtestq"
	"opdeals/internal/api"
	"opdeals/internal/avaliacoes"
	"opdeals/internal/cardimg"
	"opdeals/internal/clearance"
	"opdeals/internal/collecta"
	"opdeals/internal/compare"
	"opdeals/internal/consent"
	"opdeals/internal/expenses"
	"opdeals/internal/flaresolverr"
	"opdeals/internal/game"
	"opdeals/internal/httpx"
	"opdeals/internal/jpimport"
	"opdeals/internal/kits"
	"opdeals/internal/liga"
	"opdeals/internal/logx"
	"opdeals/internal/model"
	"opdeals/internal/packs"
	"opdeals/internal/pipeline"
	"opdeals/internal/postsale"
	"opdeals/internal/promos"
	"opdeals/internal/publishq"
	"opdeals/internal/purchases"
	"opdeals/internal/quotes"
	"opdeals/internal/store"
	"opdeals/internal/syncqueue"
	"opdeals/internal/tracking"
	"opdeals/internal/trades"
	"opdeals/internal/vitrine"
)

const importMinUSD = 3.0

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}

func run() error {
	addr := flag.String("addr", ":8080", "HTTP listen address")
	webDir := flag.String("web", "web/dist", "directory of built frontend to serve (empty to disable)")
	cachePath := flag.String("cache", "data/snapshot.json", "path to persist the scan snapshot")
	tradesPath := flag.String("trades", "data/trades.json", "path to the trade ledger (portfolio)")
	accessoriesPath := flag.String("accessories", "data/accessories.json", "path to the shared accessories ledger (sleeves, deckboxes… — not tied to a game)")
	quotesPath := flag.String("quotes", "data/quotes.json", "path to the saved buy quotes (orçamentos)")
	expensesPath := flag.String("expenses", "data/expenses.json", "path to the business expense ledger (despesas — not tied to a game)")
	purchasesPath := flag.String("purchases", "data/purchases.json", "path to the buy-order ledger (compras — one order mixes games)")
	promosPath := flag.String("promos", "data/promos.json", "path to the storefront promo-code ledger (cupons da vitrine)")
	kitsPath := flag.String("kits", "data/kits.json", "path to the storefront kit ledger (kits de N unidades de um produto)")
	vitrinePath := flag.String("vitrine", "data/vitrine.json", "path to the storefront campaign config (faixa, banner e pop-up editados na tela Vitrine)")
	packsPath := flag.String("packs", "data/packs.json", "path to the pack link ledger (case que vira box, box que vira booster)")
	syncQueuePath := flag.String("syncqueue", "data/syncqueue.json", "path to the Liga/MyP propagation queue (saídas de estoque fora da Liga)")
	writesPath := flag.String("writes", "data/writes.json", "path to the ledger of panel write codes (a repeated request is answered, not written again)")
	publishPath := flag.String("publishq", "data/publishq.json", "path to the social posting approval queue (fila do Publicador)")
	adTestsPath := flag.String("adtests", "data/adtests.json", "path to the Meta ad test approval queue (testes de anúncio do Social)")
	consentsPath := flag.String("consents", "data/consents.json", "path to the WhatsApp news opt-in ledger (aceite de novidades)")
	avaliacoesPath := flag.String("avaliacoes", "data/avaliacoes.json", "path to the site's customer reviews (avaliações pelo link /avaliar, lote 257); not the Google review ledger")
	ordersPath := flag.String("orders", "data/orders.json", "path to the storefront order ledger (pedidos pagos pelo site)")
	conversationsPath := flag.String("conversations", "data/conversations.json", "path to the post-sale WhatsApp conversation ledger (pós-venda)")
	reviewsPath := flag.String("reviews", "data/reviews.json", "path to the Google review request ledger (pedido de avaliação, um por telefone)")
	photoDir := flag.String("item-photos", "data/item-photos", "directory for photos uploaded to holdings (served under /api/item-photos/)")
	setsFlag := flag.String("sets", "", "comma-separated Liga set codes to limit (default all)")
	fxOverride := flag.Float64("fx", 0, "BRL->USD rate override (0 = fetch live)")
	concurrency := flag.Int("concurrency", 8, "max concurrent requests per source")
	verifyFloor := flag.Float64("verify-floor", 10, "verify stock + fetch live TCGplayer prices for candidate deals selling above this US$ (0 = skip)")
	livePrices := flag.Bool("live-prices", true, "use live TCGplayer listing prices for candidate deals (vs TCGCSV snapshot)")
	myPCards := flag.Bool("mypcards", false, "also scrape MyP Cards (2nd BR source; needs Chrome installed, adds ~1-3 min)")
	refreshInterval := flag.Duration("refresh-interval", 2*time.Hour, "auto-refresh interval for the deals snapshot (0 = disabled)")
	timeout := flag.Duration("timeout", 30*time.Second, "per-request timeout")
	track := flag.Bool("track", true, "capture daily collection tracking snapshots")
	trackSet := flag.String("track-set", strings.Join(game.OnePiece().DefaultTrackSets, ","), "comma-separated Liga set codes to track daily")
	captureOnce := flag.Bool("capture-once", false, "run one tracking capture then exit (for cron); does not start the HTTP server")
	trackSchedule := flag.Bool("track-schedule", false, "auto-capture tracking snapshots on track-interval; off by default — trigger manually via POST /api/tracking/capture or -capture-once")
	backfillImages := flag.Bool("backfill-images", false, "resolve and cache card image URLs for all tracked cards then exit")
	backfillImagesGame := flag.String("backfill-images-game", "onepiece", "game whose tracked cards -backfill-images resolves (onepiece, pokemon, riftbound, lorcana, gundam)")
	backfillLigaPhotosSheet := flag.String("backfill-liga-photos", "", "CSV of checked photos of our Liga listings (jogo, sku, colecao, numero, variante, url_foto, confere): caches each exact card and variant without art into its game's images.json, then exits")
	backfillLigaPhotosDry := flag.Bool("backfill-liga-photos-dry", false, "with -backfill-liga-photos, only report what would be cached")
	trackDir := flag.String("track-dir", "data/tracking", "directory to store daily tracking snapshots")
	trackSealed := flag.Bool("track-sealed", true, "also capture sealed-product (boxes/packs/decks) per-store stock as the SEALED set")
	captureSealedOnce := flag.Bool("capture-sealed-once", false, "run one sealed-product capture then exit (skips the singles scan)")
	trackTZ := flag.String("track-tz", "America/Sao_Paulo", "timezone defining the tracking calendar day")
	trackInterval := flag.Duration("track-interval", 6*time.Hour, "how often to capture a tracking snapshot (>=24h keeps the daily model)")
	trackMinPrice := flag.Float64("track-min-price", 1, "skip tracking cards whose lowest BRL price is below this (bulk commons)")
	pkmTrack := flag.Bool("pkm-track", true, "capture Pokémon (ligapokemon.com.br) tracking snapshots")
	pkmTrackDir := flag.String("pkm-track-dir", "data/tracking-pkm", "directory to store Pokémon tracking snapshots")
	pkmTradesPath := flag.String("pkm-trades", "data/trades-pkm.json", "path to the Pokémon trade ledger (portfolio)")
	pkmQuotesPath := flag.String("pkm-quotes", "data/quotes-pkm.json", "path to the Pokémon saved buy quotes")
	pkmTrackSet := flag.String("pkm-track-set", strings.Join(game.Pokemon().DefaultTrackSets, ","), "comma-separated Liga set codes to track daily for Pokémon")
	pkmTrackSealed := flag.Bool("pkm-track-sealed", true, "also capture Pokémon sealed products")
	pkmCaptureOnce := flag.Bool("pkm-capture-once", false, "run one Pokémon tracking capture then exit")
	pkmCaptureSealedOnce := flag.Bool("pkm-capture-sealed-once", false, "run one Pokémon sealed capture then exit")
	pkmJPTrack := flag.Bool("pkm-jp-track", true, "capture the secret rares of the Japanese/western Pokémon sets the Card Rush import page compares (sets not already tracked)")
	pkmJPTrackDir := flag.String("pkm-jp-track-dir", "data/jpimport-pkm", "directory to store the Card Rush import Liga snapshots")
	pkmJPTrackSet := flag.String("pkm-jp-track-set", "", "comma-separated Liga set codes for the Card Rush import capture (default: every set in the jpimport table not already tracked)")
	pkmJPCaptureOnce := flag.Bool("pkm-jp-capture-once", false, "run one Card Rush import Liga capture then exit")
	cardRushPath := flag.String("cardrush", "data/cardrush-pkm.json", "path to the Card Rush (Japan) price capture")
	rftTrack := flag.Bool("rft-track", true, "capture Riftbound (ligariftbound.com.br) tracking snapshots")
	rftTrackDir := flag.String("rft-track-dir", "data/tracking-rft", "directory to store Riftbound tracking snapshots")
	rftTradesPath := flag.String("rft-trades", "data/trades-rft.json", "path to the Riftbound trade ledger (portfolio)")
	rftQuotesPath := flag.String("rft-quotes", "data/quotes-rft.json", "path to the Riftbound saved buy quotes")
	rftTrackSet := flag.String("rft-track-set", strings.Join(game.Riftbound().DefaultTrackSets, ","), "comma-separated Liga set codes to track daily for Riftbound")
	rftTrackSealed := flag.Bool("rft-track-sealed", true, "also capture Riftbound sealed products")
	rftCaptureOnce := flag.Bool("rft-capture-once", false, "run one Riftbound tracking capture then exit")
	rftCaptureSealedOnce := flag.Bool("rft-capture-sealed-once", false, "run one Riftbound sealed capture then exit")
	rftCache := flag.String("rft-cache", "data/snapshot-rft.json", "path to persist the Riftbound deals snapshot")
	rftDeals := flag.Bool("rft-deals", true, "run the Riftbound US deals pipeline")
	lorTrack := flag.Bool("lor-track", true, "capture Lorcana (ligalorcana.com.br) tracking snapshots")
	lorTrackDir := flag.String("lor-track-dir", "data/tracking-lor", "directory to store Lorcana tracking snapshots")
	lorTradesPath := flag.String("lor-trades", "data/trades-lor.json", "path to the Lorcana trade ledger (portfolio)")
	lorQuotesPath := flag.String("lor-quotes", "data/quotes-lor.json", "path to the Lorcana saved buy quotes")
	lorTrackSet := flag.String("lor-track-set", strings.Join(game.Lorcana().DefaultTrackSets, ","), "comma-separated Liga set codes to track daily for Lorcana")
	lorTrackSealed := flag.Bool("lor-track-sealed", true, "also capture Lorcana sealed products")
	lorCaptureOnce := flag.Bool("lor-capture-once", false, "run one Lorcana tracking capture then exit")
	lorCaptureSealedOnce := flag.Bool("lor-capture-sealed-once", false, "run one Lorcana sealed capture then exit")
	lorCache := flag.String("lor-cache", "data/snapshot-lor.json", "path to persist the Lorcana deals snapshot")
	lorDeals := flag.Bool("lor-deals", true, "run the Lorcana US deals pipeline")
	gndTrack := flag.Bool("gnd-track", true, "capture Gundam (ligagundam.com.br) tracking snapshots")
	gndTrackDir := flag.String("gnd-track-dir", "data/tracking-gnd", "directory to store Gundam tracking snapshots")
	gndTradesPath := flag.String("gnd-trades", "data/trades-gnd.json", "path to the Gundam trade ledger (portfolio)")
	gndQuotesPath := flag.String("gnd-quotes", "data/quotes-gnd.json", "path to the Gundam saved buy quotes")
	gndTrackSet := flag.String("gnd-track-set", strings.Join(game.Gundam().DefaultTrackSets, ","), "comma-separated Liga set codes to track daily for Gundam")
	gndTrackSealed := flag.Bool("gnd-track-sealed", true, "also capture Gundam sealed products")
	gndCaptureOnce := flag.Bool("gnd-capture-once", false, "run one Gundam tracking capture then exit")
	gndCaptureSealedOnce := flag.Bool("gnd-capture-sealed-once", false, "run one Gundam sealed capture then exit")
	gndCache := flag.String("gnd-cache", "data/snapshot-gnd.json", "path to persist the Gundam deals snapshot")
	gndDeals := flag.Bool("gnd-deals", true, "run the Gundam US deals pipeline")
	schedule := flag.Bool("schedule", false, "run all deals refreshes and tracking captures sequentially in one Liga lane (replaces -track-schedule and the per-store refresh tickers)")
	scheduleInterval := flag.Duration("schedule-interval", 6*time.Hour, "target cadence of a full scheduler cycle (all games, deals + captures)")
	scheduleGap := flag.Duration("schedule-gap", 2*time.Minute, "pause between scheduler jobs so rate-limit windows reset")
	schedulerState := flag.String("schedule-state", "data/scheduler.json", "file recording when the last scheduler cycle ran, so a restart resumes the cadence instead of scraping again")
	flaresolverrURL := flag.String("flaresolverr", "", "FlareSolverr endpoint URL, e.g. http://flaresolverr:8191, used to fetch Cloudflare-challenged Liga hosts (empty = direct)")
	cfClearance := flag.String("cf-clearance", "", "path to the Cloudflare clearance file written by cmd/cfgate (e.g. data/cf-clearance.json); takes precedence over -flaresolverr")
	ligaProxy := flag.String("liga-proxy", "", "CONNECT proxy for Liga hosts, e.g. http://host.docker.internal:8891 — cmd/cfgate on the host, whose IPv6 egress Cloudflare accepts")
	serveOnly := flag.Bool("serve-only", false, "read-only mode for a prod instance fed by local scrapes: load snapshots and serve, never scrape (no schedulers, no background deals refresh, refresh/capture endpoints disabled)")
	adminToken := flag.String("admin-token", os.Getenv("ADMIN_TOKEN"), "token for POST /api/admin/reload (reload deals snapshots from disk after a sync); empty disables the endpoint")
	storefrontToken := flag.String("storefront-token", os.Getenv("STOREFRONT_TOKEN"), "shared secret the storefront's server routes send on POST /api/orders and /api/shipping/quote; empty disables checkout")
	collectaAPI := flag.String("collecta-api", os.Getenv("COLLECTA_API"), "base URL of the Collecta app API used to reserve and release referral coupons; empty disables coupons")
	collectaStoreToken := flag.String("collecta-store-token", os.Getenv("COLLECTA_STORE_TOKEN"), "shared secret sent as X-Store-Token to the Collecta app API")
	ligaStoreID := flag.Int("liga-store-id", 866280, "our own store id on Liga, excluded from the Brazil floor when ranking US->BR imports")
	importMax := flag.Int("import-live", 150, "max US->BR import candidates per game to also live-price on TCGplayer during a deals refresh (0 = skip)")
	flag.Parse()

	if *serveOnly {
		*schedule = false
		*trackSchedule = false
	}

	// Cloud platforms (Railway, Fly, Render, …) inject the listen port via the
	// PORT env var and run the start command without a shell, so a "-addr :$PORT"
	// never expands. Honor PORT directly unless -addr was set explicitly.
	if port := os.Getenv("PORT"); port != "" && *addr == ":8080" {
		*addr = ":" + port
	}

	logger := logx.New(os.Stderr)
	dealsLog := logger.WithPrefix("DEALS")
	trackLog := logger.WithPrefix("TRACKING")

	oneShot := *captureOnce || *captureSealedOnce || *pkmCaptureOnce || *pkmCaptureSealedOnce || *pkmJPCaptureOnce ||
		*rftCaptureOnce || *rftCaptureSealedOnce || *lorCaptureOnce || *lorCaptureSealedOnce ||
		*gndCaptureOnce || *gndCaptureSealedOnce || *backfillImages
	// The unified scheduler owns all refresh timing, so the per-store background
	// refresh goroutines are suppressed alongside one-shot runs (Load still happens).
	// Serve-only never scrapes, so it also only loads.
	loadOnly := oneShot || *schedule || *serveOnly

	var ligaFetcherFor liga.FetcherFor
	switch {
	case *cfClearance != "":
		store, err := clearance.NewStore(*cfClearance).WithProxy(*ligaProxy)
		if err != nil {
			return err
		}
		ligaFetcherFor = store.FetcherFor()
		logger.Printf("Cloudflare clearance cookies from %s for challenged Liga hosts (proxy %q)", *cfClearance, *ligaProxy)
	case *flaresolverrURL != "":
		solver := flaresolverr.New(*flaresolverrURL)
		defer solver.Close(context.Background())
		ligaFetcherFor = solver.FetcherFor()
		logger.Printf("FlareSolverr enabled at %s for Cloudflare-challenged Liga hosts", *flaresolverrURL)
	}

	tradeStore := trades.NewStore(*tradesPath, logger)
	rftTrades := trades.NewStore(*rftTradesPath, logger)
	lorTrades := trades.NewStore(*lorTradesPath, logger)
	gndTrades := trades.NewStore(*gndTradesPath, logger)

	st := store.New(*cachePath, dealsLog, pipeline.Options{
		Game:         game.OnePiece(),
		Sets:         parseSets(*setsFlag),
		FXOverride:   *fxOverride,
		Concurrency:  *concurrency,
		Timeout:      *timeout,
		VerifyFloor:  *verifyFloor,
		LivePrices:   *livePrices,
		MyPCards:     *myPCards,
		LigaFetcher:  ligaFetcherFor,
		HeldKeys:     heldCardKeys(tradeStore, compare.MatcherFor(game.OnePiece())),
		ImportMinUSD: importMinUSD,
		ImportMax:    *importMax,
	})
	scheduleDealsRefresh(st, dealsLog, *refreshInterval, 0, loadOnly)

	var rftDealsStore *store.Store
	if *rftDeals {
		rftLog := logger.WithPrefix("RFT DEALS")
		rftDealsStore = store.New(*rftCache, rftLog, pipeline.Options{
			Game:         game.Riftbound(),
			FXOverride:   *fxOverride,
			Concurrency:  *concurrency,
			Timeout:      *timeout,
			VerifyFloor:  *verifyFloor,
			LivePrices:   *livePrices,
			MyPCards:     *myPCards,
			LigaFetcher:  ligaFetcherFor,
			HeldKeys:     heldCardKeys(rftTrades, compare.MatcherFor(game.Riftbound())),
			ImportMinUSD: importMinUSD,
			ImportMax:    *importMax,
		})
		scheduleDealsRefresh(rftDealsStore, rftLog, *refreshInterval, 10*time.Minute, loadOnly)
	}

	var lorDealsStore *store.Store
	if *lorDeals {
		lorLog := logger.WithPrefix("LOR DEALS")
		lorDealsStore = store.New(*lorCache, lorLog, pipeline.Options{
			Game:        game.Lorcana(),
			FXOverride:  *fxOverride,
			Concurrency: *concurrency,
			Timeout:     *timeout,
			VerifyFloor: *verifyFloor,
			LivePrices:  *livePrices,
			LigaFetcher: ligaFetcherFor,
			HeldKeys:    heldCardKeys(lorTrades, compare.MatcherFor(game.Lorcana())),
		})
		scheduleDealsRefresh(lorDealsStore, lorLog, *refreshInterval, 20*time.Minute, loadOnly)
	}

	var gndDealsStore *store.Store
	if *gndDeals {
		gndLog := logger.WithPrefix("GND DEALS")
		gndDealsStore = store.New(*gndCache, gndLog, pipeline.Options{
			Game:        game.Gundam(),
			FXOverride:  *fxOverride,
			Concurrency: *concurrency,
			Timeout:     *timeout,
			VerifyFloor: *verifyFloor,
			LivePrices:  *livePrices,
			LigaFetcher: ligaFetcherFor,
			HeldKeys:    heldCardKeys(gndTrades, compare.MatcherFor(game.Gundam())),
		})
		scheduleDealsRefresh(gndDealsStore, gndLog, *refreshInterval, 30*time.Minute, loadOnly)
	}

	tz, err := time.LoadLocation(*trackTZ)
	if err != nil {
		logger.Printf("warning: track-tz %q: %v; falling back to UTC", *trackTZ, err)
		tz = time.UTC
	}

	opStack, opCapturer, err := buildStack(stackParams{
		game:        game.OnePiece(),
		trackDir:    *trackDir,
		tradeStore:  tradeStore,
		quotesPath:  *quotesPath,
		trackSets:   parseSets(*trackSet),
		track:       *track,
		trackSealed: *trackSealed,
		timeout:     *timeout,
		concurrency: *concurrency,
		tz:          tz,
		interval:    *trackInterval,
		minPrice:    *trackMinPrice,
		fxProvider:  func() float64 { return st.Snapshot().FXRate },
		ligaFetcher: ligaFetcherFor,
		log:         trackLog,
	})
	if err != nil {
		return err
	}
	opStack.Deals = st
	if opCapturer != nil {
		opCapturer.SetPhotoStock(stockedCardNumbers(tradeStore))
	}

	pkmLog := logger.WithPrefix("POKEMON")
	pkmStack, pkmCapturer, err := buildStack(stackParams{
		game:        game.Pokemon(),
		trackDir:    *pkmTrackDir,
		tradesPath:  *pkmTradesPath,
		quotesPath:  *pkmQuotesPath,
		trackSets:   parseSets(*pkmTrackSet),
		track:       *pkmTrack,
		trackSealed: *pkmTrackSealed,
		timeout:     *timeout,
		concurrency: *concurrency,
		tz:          tz,
		interval:    *trackInterval,
		minPrice:    *trackMinPrice,
		fxProvider:  nil,
		ligaFetcher: ligaFetcherFor,
		log:         pkmLog,
	})
	if err != nil {
		return err
	}

	jpStore := tracking.NewStore(*pkmJPTrackDir, pkmLog)
	var jpCapturer *tracking.Capturer
	if *pkmJPTrack {
		jpCapturer, err = buildJPCapturer(jpStore, pkmStack, parseSets(*pkmTrackSet), parseSets(*pkmJPTrackSet), *timeout, *concurrency, tz, *trackInterval, *trackMinPrice, ligaFetcherFor, pkmLog)
		if err != nil {
			return err
		}
	}

	rftStack, rftCapturer, err := buildStack(stackParams{
		game:        game.Riftbound(),
		trackDir:    *rftTrackDir,
		tradeStore:  rftTrades,
		quotesPath:  *rftQuotesPath,
		trackSets:   parseSets(*rftTrackSet),
		track:       *rftTrack,
		trackSealed: *rftTrackSealed,
		timeout:     *timeout,
		concurrency: *concurrency,
		tz:          tz,
		interval:    *trackInterval,
		minPrice:    *trackMinPrice,
		fxProvider:  dealsFX(rftDealsStore),
		ligaFetcher: ligaFetcherFor,
		log:         logger.WithPrefix("RIFTBOUND"),
	})
	if err != nil {
		return err
	}
	rftStack.Deals = rftDealsStore

	lorStack, lorCapturer, err := buildStack(stackParams{
		game:        game.Lorcana(),
		trackDir:    *lorTrackDir,
		tradeStore:  lorTrades,
		quotesPath:  *lorQuotesPath,
		trackSets:   parseSets(*lorTrackSet),
		track:       *lorTrack,
		trackSealed: *lorTrackSealed,
		timeout:     *timeout,
		concurrency: *concurrency,
		tz:          tz,
		interval:    *trackInterval,
		minPrice:    *trackMinPrice,
		fxProvider:  dealsFX(lorDealsStore),
		ligaFetcher: ligaFetcherFor,
		log:         logger.WithPrefix("LORCANA"),
	})
	if err != nil {
		return err
	}
	lorStack.Deals = lorDealsStore

	gndStack, gndCapturer, err := buildStack(stackParams{
		game:        game.Gundam(),
		trackDir:    *gndTrackDir,
		tradeStore:  gndTrades,
		quotesPath:  *gndQuotesPath,
		trackSets:   parseSets(*gndTrackSet),
		track:       *gndTrack,
		trackSealed: *gndTrackSealed,
		timeout:     *timeout,
		concurrency: *concurrency,
		tz:          tz,
		interval:    *trackInterval,
		minPrice:    *trackMinPrice,
		fxProvider:  dealsFX(gndDealsStore),
		ligaFetcher: ligaFetcherFor,
		log:         logger.WithPrefix("GUNDAM"),
	})
	if err != nil {
		return err
	}
	gndStack.Deals = gndDealsStore

	games := map[string]*api.GameStack{
		opStack.Game.ID:  opStack,
		pkmStack.Game.ID: pkmStack,
		rftStack.Game.ID: rftStack,
		lorStack.Game.ID: lorStack,
		gndStack.Game.ID: gndStack,
	}

	accessoryStore := trades.NewStore(*accessoriesPath, logger)
	if err := migrateAccessories(games, accessoryStore, logger); err != nil {
		return fmt.Errorf("accessories migration: %w", err)
	}
	expenseStore := expenses.NewStore(*expensesPath, logger)
	purchaseStore := purchases.NewStore(*purchasesPath, logger)

	if *backfillImages {
		gs, ok := games[*backfillImagesGame]
		if !ok {
			return fmt.Errorf("backfill-images-game: unknown game %q", *backfillImagesGame)
		}
		return backfillCardImages(context.Background(), trackLog, gs.Track, gs.Cardimg)
	}

	if *backfillLigaPhotosSheet != "" {
		return backfillLigaPhotos(*backfillLigaPhotosSheet, *backfillLigaPhotosDry, games, os.Stdout)
	}

	if *captureSealedOnce || *captureOnce {
		if opCapturer == nil {
			return fmt.Errorf("capture-once requires -track enabled")
		}
		if *captureSealedOnce {
			return opCapturer.CaptureSealed(context.Background(), time.Now())
		}
		return opCapturer.Capture(context.Background(), time.Now())
	}
	if *pkmCaptureSealedOnce || *pkmCaptureOnce {
		if pkmCapturer == nil {
			return fmt.Errorf("pkm-capture-once requires -pkm-track enabled")
		}
		if *pkmCaptureSealedOnce {
			return pkmCapturer.CaptureSealed(context.Background(), time.Now())
		}
		return pkmCapturer.Capture(context.Background(), time.Now())
	}
	if *pkmJPCaptureOnce {
		if jpCapturer == nil {
			return fmt.Errorf("pkm-jp-capture-once requires -pkm-jp-track enabled")
		}
		return jpCapturer.Capture(context.Background(), time.Now())
	}
	if *rftCaptureSealedOnce || *rftCaptureOnce {
		if rftCapturer == nil {
			return fmt.Errorf("rft-capture-once requires -rft-track enabled")
		}
		if *rftCaptureSealedOnce {
			return rftCapturer.CaptureSealed(context.Background(), time.Now())
		}
		return rftCapturer.Capture(context.Background(), time.Now())
	}
	if *lorCaptureSealedOnce || *lorCaptureOnce {
		if lorCapturer == nil {
			return fmt.Errorf("lor-capture-once requires -lor-track enabled")
		}
		if *lorCaptureSealedOnce {
			return lorCapturer.CaptureSealed(context.Background(), time.Now())
		}
		return lorCapturer.Capture(context.Background(), time.Now())
	}
	if *gndCaptureSealedOnce || *gndCaptureOnce {
		if gndCapturer == nil {
			return fmt.Errorf("gnd-capture-once requires -gnd-track enabled")
		}
		if *gndCaptureSealedOnce {
			return gndCapturer.CaptureSealed(context.Background(), time.Now())
		}
		return gndCapturer.Capture(context.Background(), time.Now())
	}

	if *schedule {
		if *trackSchedule {
			trackLog.Printf("-track-schedule is ignored while -schedule is on (the unified scheduler owns capture timing)")
		}
		jobs := make([]schedulerJob, 0, 9)
		jobs = append(jobs, dealsJob("onepiece deals", st, *scheduleInterval))
		jobs = append(jobs, captureJob("onepiece capture", opCapturer)...)
		if rftDealsStore != nil {
			jobs = append(jobs, dealsJob("riftbound deals", rftDealsStore, *scheduleInterval))
		}
		jobs = append(jobs, captureJob("riftbound capture", rftCapturer)...)
		if lorDealsStore != nil {
			jobs = append(jobs, dealsJob("lorcana deals", lorDealsStore, *scheduleInterval))
		}
		jobs = append(jobs, captureJob("lorcana capture", lorCapturer)...)
		if gndDealsStore != nil {
			jobs = append(jobs, dealsJob("gundam deals", gndDealsStore, *scheduleInterval))
		}
		jobs = append(jobs, captureJob("gundam capture", gndCapturer)...)
		jobs = append(jobs, captureJob("pokemon capture", pkmCapturer)...)
		jobs = append(jobs, captureJob("pokemon jp import capture", jpCapturer)...)
		go runUnifiedScheduler(jobs, *scheduleInterval, *scheduleGap, *schedulerState, logger.WithPrefix("SCHED"))
	} else if *trackSchedule {
		for _, c := range []*tracking.Capturer{opCapturer, pkmCapturer, rftCapturer, lorCapturer, gndCapturer} {
			if c != nil {
				startTrackingScheduler(c, *trackInterval)
			}
		}
	} else {
		trackLog.Printf("scheduler off; trigger via POST /api/tracking/capture(?game=) or -capture-once (enable with -schedule)")
	}

	srv := api.New(*webDir, games, opStack.Game.ID, accessoryStore, expenseStore, purchaseStore, *serveOnly, *adminToken)
	srv.OwnLigaStoreID = *ligaStoreID
	srv.PhotoDir = *photoDir
	srv.WritesPath = *writesPath
	srv.SyncQueue = syncqueue.NewStore(*syncQueuePath)
	srv.Publish = publishq.NewStore(*publishPath)
	srv.AdTests = adtestq.NewStore(*adTestsPath)
	srv.JPImport = &api.JPImport{Store: jpStore, CardRushPath: *cardRushPath}
	checkout, err := buildCheckout(*ordersPath, *storefrontToken, *collectaAPI, *collectaStoreToken, logger)
	if err != nil {
		return fmt.Errorf("checkout: %w", err)
	}
	srv.Checkout = checkout
	if *collectaAPI != "" && *collectaStoreToken != "" {
		srv.Arena = collecta.New(*collectaAPI, *collectaStoreToken)
	} else {
		logger.Printf("COLLECTA_API and COLLECTA_STORE_TOKEN must both be set: Arena admin disabled")
	}
	srv.Checkout.Promos = promos.NewStore(*promosPath)
	srv.Kits = kits.NewStore(*kitsPath)
	srv.Vitrine = vitrine.NewStore(*vitrinePath)
	srv.Packs = packs.NewStore(*packsPath)
	srv.Consents = consent.NewStore(*consentsPath)
	srv.Avaliacoes = avaliacoes.NewStore(*avaliacoesPath)
	if checkout.Coupons != nil {
		sweepCtx, stopSweep := context.WithCancel(context.Background())
		defer stopSweep()
		go srv.SweepCoupons(sweepCtx, time.Minute)
	}
	if checkout.Gateway != nil {
		checkCtx, stopCheck := context.WithCancel(context.Background())
		defer stopCheck()
		go srv.RunPaymentCheck(checkCtx, time.Minute)
	}
	srv.PostSale = buildPostSale(*conversationsPath, *adminToken, logger)
	if srv.PostSale.Outbox {
		srv.PostSale.Reviews = postsale.NewReviewStore(*reviewsPath)
		srv.PostSale.ReviewsLive = reviewsLive
	}
	if srv.PostSaleEnabled() {
		postSaleCtx, stopPostSale := context.WithCancel(context.Background())
		defer stopPostSale()
		go srv.RunPostSale(postSaleCtx, time.Minute)
	}
	// Num deploy o Railway manda SIGTERM: o servidor termina o que está fazendo
	// (requisições, aviso do Mercado Pago, cupom, aceite) antes de sair (G489).
	ctx, stopSignals := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stopSignals()
	ln, err := net.Listen("tcp", *addr)
	if err != nil {
		return err
	}
	logger.Printf("listening on %s (web dir %q)", *addr, *webDir)
	return serve(ctx, newHTTPServer(*addr, srv.Handler()), ln, srv.Drain, shutdownGrace, logger.Printf)
}

// migrateAccessories moves accessory holdings out of the per-game ledgers into
// the shared one. Accessories were first logged under whichever game happened to
// be selected, but they belong to none: one stock of sleeves serves every game.
// Ids, prices and listing state travel with them, so the storefront and the
// Estoque tab keep pointing at the same records.
func migrateAccessories(games map[string]*api.GameStack, dst *trades.Store, log *logx.Logger) error {
	moved := 0
	for _, gs := range games {
		if gs.Trades == nil {
			continue
		}
		taken, err := gs.Trades.Take(func(t trades.Trade) bool { return t.Kind == trades.KindAccessory })
		if err != nil {
			return err
		}
		if err := dst.Append(taken); err != nil {
			return err
		}
		moved += len(taken)
	}
	if moved > 0 {
		log.Printf("moved %d accessory holdings out of the per-game ledgers into the shared one", moved)
	}
	return nil
}

// scheduleDealsRefresh loads a deals store's cached snapshot and starts its
// background refresh cycle: an immediate refresh when the cache is missing or
// stale, then a ticker at interval. The stagger delays a game's first refresh
// so the per-game full scans don't hit TCGplayer and the Liga CDN at once.
// One-shot capture runs skip all background refreshing.
func scheduleDealsRefresh(st *store.Store, logger *logx.Logger, interval, stagger time.Duration, oneShot bool) {
	if err := st.Load(); err != nil {
		logger.Printf("warning: %v", err)
	}
	if oneShot {
		return
	}
	ready, _, snap := st.Status()
	stale := interval > 0 && !snap.UpdatedAt.IsZero() && time.Since(snap.UpdatedAt) > interval
	if !ready || stale {
		if stale {
			logger.Printf("cached snapshot is %v old; refreshing in background", time.Since(snap.UpdatedAt).Round(time.Hour))
		} else {
			logger.Printf("no cached snapshot; starting initial scan in background")
		}
		go func() {
			time.Sleep(stagger)
			st.Refresh(context.Background())
		}()
	}
	if interval > 0 {
		go func() {
			time.Sleep(stagger)
			ticker := time.NewTicker(interval)
			defer ticker.Stop()
			for range ticker.C {
				st.Refresh(context.Background())
			}
		}()
	}
}

// dealsFX exposes a deals store's live FX rate to the tracking capturer; nil
// when the game has no deals pipeline.
func dealsFX(st *store.Store) func() float64 {
	if st == nil {
		return nil
	}
	return func() float64 { return st.Snapshot().FXRate }
}

type schedulerJob struct {
	name string
	run  func(context.Context) error
}

// dealsJob refreshes a deals snapshot unless it is already younger than maxAge,
// so a server restart doesn't rescan data that is still fresh.
func dealsJob(name string, st *store.Store, maxAge time.Duration) schedulerJob {
	return schedulerJob{name: name, run: func(ctx context.Context) error {
		_, _, snap := st.Status()
		if age := time.Since(snap.UpdatedAt); !snap.UpdatedAt.IsZero() && age < maxAge {
			return fmt.Errorf("snapshot is %v old, still fresh: skipping", age.Round(time.Minute))
		}
		return st.Refresh(ctx)
	}}
}

// readCycleTime reports when the last scheduler cycle started. A missing or
// unreadable file simply means "no cycle on record".
func readCycleTime(path string) (time.Time, bool) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return time.Time{}, false
	}
	var state struct {
		LastCycle time.Time `json:"lastCycle"`
	}
	if err := json.Unmarshal(raw, &state); err != nil || state.LastCycle.IsZero() {
		return time.Time{}, false
	}
	return state.LastCycle, true
}

func writeCycleTime(path string, at time.Time, log *logx.Logger) {
	raw, err := json.MarshalIndent(struct {
		LastCycle time.Time `json:"lastCycle"`
	}{at}, "", "  ")
	if err != nil {
		return
	}
	if err := os.WriteFile(path, raw, 0o644); err != nil {
		log.Printf("scheduler state: %v", err)
	}
}

// captureJob wraps a game's tracking capture; a nil capturer (tracking
// disabled) contributes no job.
func captureJob(name string, c *tracking.Capturer) []schedulerJob {
	if c == nil {
		return nil
	}
	return []schedulerJob{{name: name, run: func(ctx context.Context) error {
		return c.Capture(ctx, time.Now())
	}}}
}

// runUnifiedScheduler serializes every Liga-heavy job into one lane: exactly
// one scan runs at a time so it gets the full polite request budget instead of
// competing with the other games' scans for Liga's shared rate limit. Each
// cycle runs all jobs in order with a gap between them, then sleeps until
// cycleStart+interval (an overrunning cycle starts the next immediately).
func runUnifiedScheduler(jobs []schedulerJob, interval, gap time.Duration, statePath string, log *logx.Logger) {
	log.Printf("unified scheduler: %d jobs per cycle, cadence %v, gap %v", len(jobs), interval, gap)

	// The cadence is measured from the last cycle that actually ran, not from
	// process start, so restarting (a rebuild, a crash, a config change) does not
	// re-scrape Liga off-schedule.
	if last, ok := readCycleTime(statePath); ok {
		if wait := interval - time.Since(last); wait > 0 {
			log.Printf("last cycle ran %v ago; next one in %v", time.Since(last).Round(time.Minute), wait.Round(time.Minute))
			time.Sleep(wait)
		}
	}

	for cycle := 1; ; cycle++ {
		cycleStart := time.Now()
		writeCycleTime(statePath, cycleStart, log)
		for i, j := range jobs {
			if i > 0 && gap > 0 {
				time.Sleep(gap)
			}
			jobStart := time.Now()
			log.Printf("cycle %d [%d/%d] %s: starting", cycle, i+1, len(jobs), j.name)
			if err := j.run(context.Background()); err != nil {
				log.Printf("cycle %d [%d/%d] %s: %v", cycle, i+1, len(jobs), j.name, err)
				continue
			}
			log.Printf("cycle %d [%d/%d] %s: done in %v", cycle, i+1, len(jobs), j.name, time.Since(jobStart).Round(time.Second))
		}
		elapsed := time.Since(cycleStart)
		log.Printf("cycle %d complete in %v", cycle, elapsed.Round(time.Second))
		if sleep := interval - elapsed; sleep > 0 {
			time.Sleep(sleep)
		}
	}
}

type stackParams struct {
	game        game.Game
	trackDir    string
	tradesPath  string
	tradeStore  *trades.Store
	quotesPath  string
	trackSets   []string
	track       bool
	trackSealed bool
	timeout     time.Duration
	concurrency int
	tz          *time.Location
	interval    time.Duration
	minPrice    float64
	fxProvider  func() float64
	ligaFetcher liga.FetcherFor
	log         *logx.Logger
}

// ligaFetcherOr returns the configured Cloudflare transport for a game, or the
// direct client unchanged when the process was started without one.
func ligaFetcherOr(factory liga.FetcherFor, direct *httpx.Client, g game.Game) liga.Fetcher {
	if factory == nil {
		return direct
	}
	return factory(direct, g)
}

// buildStack assembles one game's BR tracking state: its snapshot store, image
// cache, trade ledger, and (when tracking is enabled) a Liga capturer wired to
// that game's host, set list, and floor languages. It returns the API stack plus
// the capturer (nil when tracking is off) for scheduling / one-shot captures.
func buildStack(p stackParams) (*api.GameStack, *tracking.Capturer, error) {
	trackStore := tracking.NewStore(p.trackDir, p.log)

	imgHTTP, err := httpx.New(p.timeout)
	if err != nil {
		return nil, nil, fmt.Errorf("%s image http client: %w", p.game.ID, err)
	}
	imgStore := cardimg.NewStore(filepath.Join(p.trackDir, "images.json"), ligaFetcherOr(p.ligaFetcher, imgHTTP, p.game), p.log, p.game.ImageURLRe, p.game.UniqueCardNumbers)

	tradeStore := p.tradeStore
	if tradeStore == nil {
		tradeStore = trades.NewStore(p.tradesPath, p.log)
	}
	quoteStore := quotes.NewStore(p.quotesPath, p.log)

	var capturer *tracking.Capturer
	if p.track {
		httpClient, err := httpx.NewThrottled(p.timeout)
		if err != nil {
			return nil, nil, fmt.Errorf("%s tracking http client: %w", p.game.ID, err)
		}
		fetcher := ligaFetcherOr(p.ligaFetcher, httpClient, p.game)
		ligaClient := liga.New(fetcher, p.log, p.concurrency, p.trackSets, p.game)
		capturer = tracking.NewCapturer(p.log, ligaClient, trackStore, p.trackSets, p.minPrice, p.tz, p.interval, p.trackSealed, p.game.FloorLangs, p.fxProvider, imgStore)
	}

	return &api.GameStack{
		Game:     p.game,
		Track:    trackStore,
		Capturer: capturer,
		Cardimg:  imgStore,
		Trades:   tradeStore,
		Quotes:   quoteStore,
	}, capturer, nil
}

func buildJPCapturer(store *tracking.Store, pkm *api.GameStack, tracked, only []string, timeout time.Duration, concurrency int, tz *time.Location, interval time.Duration, minPrice float64, fetcherFor liga.FetcherFor, log *logx.Logger) (*tracking.Capturer, error) {
	skip := make(map[string]bool, len(tracked))
	for _, s := range tracked {
		skip[s] = true
	}
	sets := only
	if len(sets) == 0 {
		for _, s := range jpimport.LigaSets() {
			if !skip[s] {
				sets = append(sets, s)
			}
		}
	}
	if len(sets) == 0 {
		return nil, nil
	}
	httpClient, err := httpx.NewThrottled(timeout)
	if err != nil {
		return nil, fmt.Errorf("jp import tracking http client: %w", err)
	}
	g := pkm.Game
	ligaClient := liga.New(ligaFetcherOr(fetcherFor, httpClient, g), log, concurrency, sets, g)
	c := tracking.NewCapturer(log, ligaClient, store, sets, minPrice, tz, interval, false, g.FloorLangs, nil, pkm.Cardimg)
	c.SetCardFilter(func(l model.BrazilListing) bool { return jpimport.IsSecret(l.Name, l.Number) })
	return c, nil
}

// backfillItems lists the cards whose art -backfill-images resolves: every
// card of each set's latest capture, plus the photo-only pages of stocked
// cards below the price minimum (G592), which have no capture day.
func backfillItems(ts *tracking.Store) ([]cardimg.Item, int, error) {
	sets, err := ts.ListSets()
	if err != nil {
		return nil, 0, fmt.Errorf("backfill list sets: %w", err)
	}
	var items []cardimg.Item
	seen := map[string]bool{}
	for _, set := range sets {
		day, ok, err := ts.LatestDay(set)
		if err != nil || !ok {
			continue
		}
		for _, c := range day.Cards {
			items = append(items, cardimg.Item{Set: set, Number: c.Number, PageURL: c.URL})
			seen[set+"|"+model.NormalizeNumber(c.Number)] = true
		}
	}
	for _, p := range ts.PhotoPages() {
		if seen[p.Set+"|"+p.Number] {
			continue
		}
		items = append(items, cardimg.Item{Set: p.Set, Number: p.Number, PageURL: p.URL})
	}
	return items, len(sets), nil
}

func backfillCardImages(ctx context.Context, logger *logx.Logger, ts *tracking.Store, is *cardimg.Store) error {
	items, sets, err := backfillItems(ts)
	if err != nil {
		return err
	}
	logger.Printf("cardimg: backfilling %d cards from %d sets", len(items), sets)
	resolved, total := is.Warm(ctx, items, 2, 700*time.Millisecond)
	logger.Printf("cardimg: backfill done: %d/%d resolved", resolved, total)
	return nil
}

func startTrackingScheduler(capturer *tracking.Capturer, interval time.Duration) {
	check := interval / 8
	if check < time.Minute {
		check = time.Minute
	}
	if check > 30*time.Minute {
		check = 30 * time.Minute
	}
	go func() {
		capturer.Capture(context.Background(), time.Now())
		ticker := time.NewTicker(check)
		defer ticker.Stop()
		for range ticker.C {
			capturer.Capture(context.Background(), time.Now())
		}
	}()
}

// heldCardKeys returns a live snapshot of the portfolio's held-card match keys so
// the deals pipeline live-prices cards you own on TCGplayer, not just candidate
// deals. Sold trades are skipped since they no longer need a current price.
func heldCardKeys(ledger *trades.Store, m compare.Matcher) func() []string {
	return func() []string {
		all, err := ledger.List()
		if err != nil {
			return nil
		}
		keys := make([]string, 0, len(all))
		for _, t := range all {
			if t.Status == "sold" || t.Kind != "" {
				continue
			}
			keys = append(keys, m.LookupKey(t.Number, t.Name, t.Set))
		}
		return keys
	}
}

// stockedCardNumbers returns the normalized numbers of the cards in stock. The
// capture uses it to keep the Liga page address (never the price) of a stocked
// card below -track-min-price, so its photo still loads (G592).
func stockedCardNumbers(ledger *trades.Store) func() map[string]bool {
	return func() map[string]bool {
		all, err := ledger.List()
		if err != nil {
			return nil
		}
		out := make(map[string]bool, len(all))
		for _, t := range all {
			if t.Status == "sold" || t.Qty <= 0 || (t.Kind != "" && t.Kind != trades.KindSingle) {
				continue
			}
			if n := model.NormalizeNumber(t.Number); n != "" {
				out[n] = true
			}
		}
		return out
	}
}

func parseSets(s string) []string {
	if strings.TrimSpace(s) == "" {
		return nil
	}
	parts := strings.Split(s, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p != "" {
			out = append(out, p)
		}
	}
	return out
}
