import { ApiError, errorMessage, networkError, unreadableError } from "./errors";
import { ligaLanguage, type PickedCard } from "./pickedCards";
import type { FormCode } from "./formCode";
import { addWriteCode } from "./writeCode";

export interface Deal {
  number: string;
  name: string;
  set?: string;
  rarity: string;
  variant: string;
  source: string;
  buyUrl: string;
  tcgUrl: string;
  lowBRL: number;
  buyUSD: number;
  sellUSD: number;
  marginPct: number;
  profitUSD: number;
  verified: boolean;
  usListings: number;
  usQty: number;
  brCopies: number;
  brSellers: number;
}

export interface DealsResponse {
  ready: boolean;
  refreshing: boolean;
  updatedAt: string;
  fxRate: number;
  count: number;
  deals: Deal[];
  sets: string[];
}

export interface Status {
  ready: boolean;
  refreshing: boolean;
  updatedAt: string;
  fxRate: number;
  listings: number;
  prices: number;
}

// DealSource scopes a deals query to one Brazilian marketplace. "liga" matches
// every per-game Liga source; "" keeps the historical cheapest-across-sources
// behaviour.
export type DealSource = "" | "liga" | "mypcards";

export interface DealFilters {
  minMargin: number;
  minPrice: number;
  sort: string;
  set: string;
  source: DealSource;
  limit: number;
  verifiedOnly: boolean;
  spOnly: boolean;
  ignoreMinMargin: boolean;
}

const base = "/api";

// The active game scopes every BR tracking call (?game=). One Piece is the
// default so existing links keep working; Pokémon adds the second game.
let currentGame = readGame();

function readGame(): string {
  try {
    const u = new URLSearchParams(window.location.search).get("game");
    if (u) {
      return u;
    }
    return localStorage.getItem("game") ?? "onepiece";
  } catch {
    return "onepiece";
  }
}

export function getGame(): string {
  return currentGame;
}

export function setGame(g: string): void {
  currentGame = g;
  try {
    localStorage.setItem("game", g);
  } catch {
    // ignore storage failures (private mode)
  }
}

// gp appends the active game to a params object so BR tracking endpoints resolve
// to the right per-game store.
function gp(params: URLSearchParams): URLSearchParams {
  params.set("game", currentGame);
  return params;
}

export interface GameInfo {
  id: string;
  name: string;
  hasDeals: boolean;
  hasMyP: boolean;
  multiLang: boolean;
}

let gamesCache: GameInfo[] = [];

export async function getGames(): Promise<{ default: string; games: GameInfo[] }> {
  const data = await getJSON<{ default: string; games: GameInfo[] }>(`${base}/games`);
  gamesCache = data.games;
  return data;
}

// gameHasDeals reports whether a game runs the US deals pipeline, from the last
// /api/games response. Before that loads, only Pokémon is assumed BR-only.
export function gameHasDeals(id: string): boolean {
  const info = gamesCache.find((g) => g.id === id);
  return info ? info.hasDeals : id !== "pokemon";
}

// gameIsMultiLang reports whether a game's Brazil market prices every language as
// the same product, making a listing's language worth showing. Before /api/games
// loads, only Pokémon is assumed multi-language.
export function gameIsMultiLang(id: string): boolean {
  const info = gamesCache.find((g) => g.id === id);
  return info ? info.multiLang : id === "pokemon";
}

async function getJSON<T>(url: string, headers?: Record<string, string>): Promise<T> {
  const res = await fetch(url, headers ? { headers } : undefined);
  if (!res.ok) {
    throw await requestError(res, false);
  }
  return readJSON<T>(res, false);
}

// write diz se o pedido gravava algo: aí o aviso manda conferir antes de repetir.
async function requestError(res: Response, write = true): Promise<ApiError> {
  const text = await res.text().catch(() => "");
  return new ApiError(res.status, errorMessage(res.status, text, write), jsonBody(text));
}

function jsonBody(text: string): unknown {
  if (!text.trimStart().startsWith("{")) {
    return undefined;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

async function readJSON<T>(res: Response, write = true): Promise<T> {
  try {
    return (await res.json()) as T;
  } catch {
    const html = res.headers.get("Content-Type")?.startsWith("text/html") ?? false;
    throw unreadableError(res.status, html, write);
  }
}

export function getStatus(): Promise<Status> {
  return getJSON<Status>(`${base}/status?${gp(new URLSearchParams()).toString()}`);
}

export function getDeals(filters: DealFilters): Promise<DealsResponse> {
  const params = gp(new URLSearchParams({
    minMargin: String(filters.ignoreMinMargin ? -1e9 : filters.minMargin),
    minPrice: String(filters.minPrice),
    sort: filters.sort,
    limit: String(filters.limit),
    requireInStock: String(filters.verifiedOnly),
    spOnly: String(filters.spOnly),
  }));
  if (filters.set) {
    params.set("set", filters.set);
  }
  if (filters.source) {
    params.set("source", filters.source);
  }
  return getJSON<DealsResponse>(`${base}/deals?${params.toString()}`);
}

export function searchDeals(query: string, source: DealSource = "", limit = 200): Promise<DealsResponse> {
  const params = gp(new URLSearchParams({ q: query, limit: String(limit) }));
  if (source) {
    params.set("source", source);
  }
  return getJSON<DealsResponse>(`${base}/search?${params.toString()}`);
}

export function triggerRefresh(): Promise<void> {
  return startJob("refresh");
}

// O servidor do ar só mostra os dados: responde 200 e started=false sem ler nada.
async function startJob(path: string): Promise<void> {
  const res = await fetch(`${base}/${path}?${gp(new URLSearchParams()).toString()}`, { method: "POST" });
  if (!res.ok) {
    throw await requestError(res);
  }
  const { started } = await readJSON<{ started: boolean }>(res);
  if (!started) {
    throw new ApiError(res.status, "Não começou. Este servidor só mostra os dados que recebe, não busca novos.");
  }
}

export interface CardTrend {
  set?: string;
  number: string;
  name: string;
  lowBRL: number;
  prevBRL: number;
  deltaPct: number;
  url: string;
}

export type TrendRange = "daily" | "weekly" | "monthly";

export interface TrendsResponse {
  set: string;
  range: TrendRange;
  date: string;
  prevDate: string;
  count: number;
  trends: CardTrend[];
}

export interface CardSeller {
  storeId: number;
  storeName: string;
  units: number;
  revenueBRL: number;
  priceBRL: number;
  language?: string;
}

export interface LangSale {
  code: string;
  units: number;
  revenueBRL: number;
}

export interface CardSale {
  set?: string;
  number: string;
  name: string;
  url?: string;
  units: number;
  revenueBRL: number;
  sellers?: CardSeller[];
  languages?: LangSale[];
}

export interface SnapshotSales {
  date: string;
  prevDate: string;
  capturedAt?: string;
  prevCapturedAt?: string;
  units: number;
  revenueBRL: number;
  cards: CardSale[];
}

export function getSalesBySnapshot(
  set: string,
  from = "",
  to = "",
): Promise<{ set: string; from: string; to: string; snapshots: SnapshotSales[] }> {
  const params = gp(new URLSearchParams({ set }));
  if (from) {
    params.set("from", from);
  }
  if (to) {
    params.set("to", to);
  }
  return getJSON<{ set: string; from: string; to: string; snapshots: SnapshotSales[] }>(
    `${base}/tracking/sold-by-snapshot?${params.toString()}`,
  );
}

export interface StoreStat {
  storeId: number;
  storeName: string;
  unitsSold: number;
  revenueBRL: number;
  cards: CardSale[];
}

export interface LeaderboardResponse {
  set: string;
  from: string;
  to: string;
  sort: string;
  stores: StoreStat[];
}

export interface PricePoint {
  date: string;
  lowBRL: number;
}

export interface CardHistoryResponse {
  set: string;
  number: string;
  points: PricePoint[];
}

export interface DatesResponse {
  set: string;
  dates: string[];
}

export function getTrends(set = "OP-16", range: TrendRange = "daily"): Promise<TrendsResponse> {
  const params = gp(new URLSearchParams({ set, range }));
  return getJSON<TrendsResponse>(`${base}/tracking/trends?${params.toString()}`);
}

export function getLeaderboard(
  set: string,
  sort: "units" | "revenue",
  from = "",
  to = "",
): Promise<LeaderboardResponse> {
  const params = gp(new URLSearchParams({ set, sort }));
  if (from) {
    params.set("from", from);
  }
  if (to) {
    params.set("to", to);
  }
  return getJSON<LeaderboardResponse>(`${base}/tracking/leaderboard?${params.toString()}`);
}

export interface LatestSnapshot {
  capturedAt: string;
  date: string;
  set: string;
}

export function getLatestSnapshot(): Promise<LatestSnapshot> {
  return getJSON<LatestSnapshot>(`${base}/tracking/latest?${gp(new URLSearchParams()).toString()}`);
}

export function getTrackingDates(set = "OP-16"): Promise<DatesResponse> {
  const params = gp(new URLSearchParams({ set }));
  return getJSON<DatesResponse>(`${base}/tracking/dates?${params.toString()}`);
}

export function getRecentSnapshots(limit = 12): Promise<{ dates: string[] }> {
  const params = gp(new URLSearchParams({ limit: String(limit) }));
  return getJSON<{ dates: string[] }>(`${base}/tracking/snapshots?${params.toString()}`);
}

export interface StoreInventoryStat {
  storeId: number;
  storeName: string;
  units: number;
  cards: number;
  valueBRL: number;
  topCardNumber: string;
  topCardName: string;
  topCardBRL: number;
}

export interface CardHolder {
  storeId: number;
  storeName: string;
  quantity: number;
}

export interface ExpensiveCard {
  number: string;
  name: string;
  lowBRL: number;
  totalQty: number;
  stores: number;
  holders: CardHolder[];
}

export interface InventorySummary {
  date: string;
  activeStores: number;
  totalUnits: number;
  totalValue: number;
  stores: StoreInventoryStat[];
  expensive: ExpensiveCard[];
}

export interface InventoryResponse {
  set: string;
  ready: boolean;
  summary: InventorySummary;
}

export function getInventory(set = "OP-16"): Promise<InventoryResponse> {
  const params = gp(new URLSearchParams({ set }));
  return getJSON<InventoryResponse>(`${base}/tracking/inventory?${params.toString()}`);
}

export interface BuyoutCandidate {
  set?: string;
  number: string;
  name: string;
  url: string;
  floor: number;
  nextFloor: number;
  liftPct: number;
  buyoutCost: number;
  shippingCost: number;
  storeCount: number;
  copiesToClear: number;
  profitBRL: number;
  nmSupply: number;
  sellers: number;
  score: number;
  sellUSD?: number;
  tcgUrl?: string;
}

export type BuyoutSort = "best" | "score" | "lift" | "profit" | "copies";

export type BuyoutMode = "buyout" | "snipe";

export interface BuyoutResponse {
  set: string;
  date: string;
  ready: boolean;
  budget: number;
  minFloor: number;
  shipping: number;
  fxRate: number;
  sort: string;
  mode?: BuyoutMode;
  minGap?: number;
  candidates: BuyoutCandidate[];
}

export function getTrackingSets(): Promise<{ sets: string[] }> {
  return getJSON<{ sets: string[] }>(`${base}/tracking/sets?${gp(new URLSearchParams()).toString()}`);
}

export function getBuyout(
  set: string,
  budget: number,
  minFloor: number,
  shipping: number,
  sort: BuyoutSort = "best",
  mainChars = false,
  mode: BuyoutMode = "buyout",
  minGap = 50,
  spOnly = false,
): Promise<BuyoutResponse> {
  const params = gp(new URLSearchParams({
    set,
    budget: String(budget),
    minFloor: String(minFloor),
    shipping: String(shipping),
    sort,
  }));
  if (mainChars) {
    params.set("chars", "main");
  }
  if (spOnly) {
    params.set("sp", "true");
  }
  if (mode === "snipe") {
    params.set("mode", "snipe");
    params.set("minGap", String(minGap));
  }
  return getJSON<BuyoutResponse>(`${base}/tracking/buyout?${params.toString()}`);
}

export function triggerCapture(sealed = false): Promise<void> {
  return startJob(sealed ? "tracking/capture-sealed" : "tracking/capture");
}

export interface TrackCard {
  number: string;
  name: string;
  lowBRL: number;
}

export function getCards(set: string): Promise<{ set: string; cards: TrackCard[] }> {
  const params = gp(new URLSearchParams({ set }));
  return getJSON<{ set: string; cards: TrackCard[] }>(`${base}/tracking/cards?${params.toString()}`);
}

// imgVersion busts browser-cached card images (max-age=86400) when the server
// side has re-resolved them — bumped after the poisoned set-insensitive cache
// served wrong art for per-set-numbered games.
const imgVersion = "3";

// game overrides the switcher for screens that show several games at once (the
// purchases page), where the active game would resolve another game's art.
export function cardImageURL(set: string, number: string, productID?: number, game?: string): string {
  const params = gp(new URLSearchParams({ set, number, v: imgVersion }));
  if (productID) {
    params.set("productID", String(productID));
  }
  if (game) {
    params.set("game", game);
  }
  return `${base}/card-image?${params.toString()}`;
}

// imageProxyURL routes a product's own art through our server. The CDNs that
// host it (Liga, TCGplayer, marketplaces) send no CORS headers, so a canvas
// can't draw those images directly — every hand-picked image came out as a hole
// in the exported list until it went same-origin.
export function imageProxyURL(url: string): string {
  return `${base}/image?url=${encodeURIComponent(url)}`;
}

export function tcgProductImageURL(productID: number): string {
  return `https://product-images.tcgplayer.com/fit-in/200x279/${productID}.jpg`;
}

export function tcgProductURL(productID: number): string {
  return `https://www.tcgplayer.com/product/${productID}`;
}

// productIDFromTcgURL pulls the TCGplayer product id out of a tcgUrl
// (".../product/696052"), so card art can be resolved by the per-variant
// TCGplayer image instead of the number-keyed Liga fallback (which serves base
// art for special prints like "Kuzan (Manga)").
export function productIDFromTcgURL(url?: string): number | undefined {
  if (!url) {
    return undefined;
  }
  const m = url.match(/\/product\/(\d+)/);
  return m ? Number(m[1]) : undefined;
}

// dealCardKey resolves a deal's set/number for image and selection lookups.
// Liga buyUrls carry ?ed=/&num= query params; other sources (mypcards) use a
// path-based product URL, so fall back to the deal's own fields, which every
// source populates.
function dealCardKey(deal: Deal): { set: string; number: string } | null {
  let set = deal.set ?? "";
  let number = deal.number;
  try {
    const u = new URL(deal.buyUrl);
    set = u.searchParams.get("ed") ?? set;
    number = u.searchParams.get("num") ?? number;
  } catch {
    // Non-URL buyUrl — fall through to the deal fields.
  }
  if (!set) {
    return null;
  }
  return { set, number };
}

// dealKey identifica a linha da oferta: a mesma página da TCGplayer pode servir a mais de
// um anúncio do Brasil, e cada anúncio aparece uma vez só.
export function dealKey(deal: Deal): string {
  return [deal.source, deal.buyUrl, deal.number, deal.tcgUrl].join("|");
}

export function dealSelection(deal: Deal): PickedCard | null {
  const key = dealCardKey(deal);
  if (!key) {
    return null;
  }
  return {
    set: key.set,
    number: key.number,
    name: deal.name,
    priceBRL: deal.lowBRL,
    game: currentGame,
    // A MyP Cards não diz o idioma do anúncio.
    lang: deal.source.startsWith("liga") ? ligaLanguage(currentGame) : undefined,
  };
}

export function dealImageURL(deal: Deal): string | null {
  const key = dealCardKey(deal);
  if (!key) {
    return null;
  }
  const params = gp(new URLSearchParams({ set: key.set, number: key.number, v: imgVersion }));
  const ligaUrl = deal.buyUrl.includes("ed=");
  if (ligaUrl) {
    // Liga: let the backend resolve the number-keyed Liga page image, unchanged.
    params.set("url", deal.buyUrl);
  } else {
    // Other sources carry no Liga page; use the exact TCGplayer product art.
    const productID = productIDFromTcgURL(deal.tcgUrl);
    if (productID) {
      params.set("productID", String(productID));
    }
  }
  return `${base}/card-image?${params.toString()}`;
}

export async function exportImage(cards: { game?: string; set: string; number: string }[]): Promise<Blob> {
  const res = await fetch(`${base}/export/image?${gp(new URLSearchParams()).toString()}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cards }),
  });
  if (!res.ok) {
    throw await requestError(res, false);
  }
  return await res.blob();
}

export type SaleChannel = "liga" | "myp" | "site" | "balcao" | "outros";

export type WriteOffReason = "aberto" | "perda" | "brinde" | "uso";

export interface Trade {
  id: string;
  kind?: "sealed" | "accessory";
  number: string;
  name: string;
  set: string;
  variant?: string;
  condition?: string;
  gtin?: string;
  qty: number;
  buyBRL: number;
  shippingBRL: number;
  orderShippingBRL?: number;
  store?: string;
  buyDate?: string;
  delivered?: boolean;
  // The buy order this item came in; empty when it was logged on its own.
  purchaseID?: string;
  refUSD?: number;
  manualBRL?: number;
  askBRL?: number;
  listed?: boolean;
  imageURL?: string;
  photos?: string[];
  featured?: boolean;
  cardBRL?: number;
  shipsFrom?: string;
  ligaListed?: boolean;
  ligaQty?: number;
  ligaPriceBRL?: number;
  ligaAt?: string;
  status: "holding" | "sold";
  sellPrice?: number;
  sellCurrency?: "BRL" | "USD";
  sellDate?: string;
  buyer?: string;
  channel?: SaleChannel;
  writeOff?: WriteOffReason;
  semLastro?: boolean;
  // O lote de onde saiu uma venda de parte dele.
  splitFrom?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TradeView extends Trade {
  costBRL: number;
  marketUSD: number;
  marketKnown: boolean;
  tcgUrl?: string;
  valueBRL: number;
  profitBRL: number;
  marginPct: number;
  realized: boolean;
}

export interface PortfolioSummary {
  targetPct: number;
  fxRate: number;
  holdings: number;
  investedBRL: number;
  marketBRL: number;
  unrealizedBRL: number;
  sold: number;
  costOfSoldBRL: number;
  proceedsBRL: number;
  realizedBRL: number;
  totalPnLBRL: number;
}

export interface PortfolioResponse {
  targetPct: number;
  fxRate: number;
  // The game's own items only. The shared accessories stay in trades but are
  // summarized once, apart, in accessoriesSummary (G593).
  summary: PortfolioSummary;
  accessoriesSummary?: PortfolioSummary;
  trades: TradeView[];
}

export interface QuoteMatch {
  number: string;
  name: string;
  set: string;
  variant?: string;
  marketUSD: number;
  marketBRL: number;
  ligaLowBRL?: number;
  ligaAvgBRL?: number;
  ligaUrl?: string;
  productID?: number;
}

export interface QuoteItem {
  number: string;
  name: string;
  set: string;
  variant?: string;
  qty: number;
  unitBRL: number;
  pct?: number;
  marketUSD?: number;
  ligaLowBRL?: number;
  ligaAvgBRL?: number;
  ligaUrl?: string;
  productID?: number;
}

export type QuoteMarket = "tcg" | "liga";

export interface Quote {
  id: string;
  name: string;
  pct: number;
  market?: QuoteMarket;
  fxRate?: number;
  items: QuoteItem[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export function getPortfolio(pct: number): Promise<PortfolioResponse> {
  const params = gp(new URLSearchParams({ pct: String(pct) }));
  return getJSON<PortfolioResponse>(`${base}/trades?${params.toString()}`);
}

// A Liga order is packed out of whatever the buyer picked, so it mixes games.
// SaleRow therefore carries its own game instead of following the game switcher,
// and /api/sales takes no ?game= param.
export interface SaleRow extends TradeView {
  game: string;
  gameName: string;
}

export function listSales(): Promise<{ sales: SaleRow[] }> {
  return getJSON<{ sales: SaleRow[] }>(`${base}/sales`);
}

export type SyncStatus = "pending" | "done" | "error";

export interface SyncTask {
  id: string;
  game: string;
  tradeID: string;
  name: string;
  number?: string;
  variant?: string;
  condition?: string;
  target: "liga" | "myp";
  action: "remove" | "restore";
  qty: number;
  reason?: string;
  status: SyncStatus;
  error?: string;
  createdAt: string;
  doneAt?: string;
}

export function listSyncQueue(status?: SyncStatus): Promise<{ tasks: SyncTask[] }> {
  const params = new URLSearchParams();
  if (status) {
    params.set("status", status);
  }
  return getJSON<{ tasks: SyncTask[] }>(`${base}/syncqueue?${params.toString()}`);
}

export function markSyncDone(id: string): Promise<SyncTask> {
  return sendJSON<SyncTask>(`${base}/syncqueue/${id}/done`, "POST", {});
}

export function retrySync(id: string): Promise<SyncTask> {
  return sendJSON<SyncTask>(`${base}/syncqueue/${id}/retry`, "POST", {});
}

// Avaliações do site (lote 257): só as que o cliente mandou pelo link do pedido.
export type ReviewHideReason = "spam" | "ofensa";

export interface ReviewItemStars {
  linha: number;
  sku: string;
  stockSku?: string;
  nome: string;
  nota: number;
}

export interface Review {
  orderId: string;
  orderNumber: number;
  stars: number;
  comment?: string;
  items?: ReviewItemStars[];
  displayName: string;
  city?: string;
  at: string;
  reply?: { texto: string; em: string };
  hidden?: { motivo: ReviewHideReason; em: string };
  seen: boolean;
}

export interface ReviewList {
  reviews: Review[];
  average: number;
  count: number;
  lowUnseen: number;
}

export function listReviews(): Promise<ReviewList> {
  return getJSON<ReviewList>(`${base}/avaliacoes`);
}

export function lowReviewsUnseen(): Promise<{ lowUnseen: number }> {
  return getJSON<{ lowUnseen: number }>(`${base}/avaliacoes/pendentes`);
}

export function markReviewsSeen(): Promise<{ marked: number }> {
  return sendJSON<{ marked: number }>(`${base}/avaliacoes/vistas`, "POST", {});
}

export function replyReview(orderId: string, text: string): Promise<Review> {
  return sendJSON<Review>(`${base}/avaliacoes/${encodeURIComponent(orderId)}/resposta`, "POST", { text });
}

export function hideReview(orderId: string, reason: ReviewHideReason): Promise<Review> {
  return sendJSON<Review>(`${base}/avaliacoes/${encodeURIComponent(orderId)}/ocultar`, "POST", { reason });
}

export function showReview(orderId: string): Promise<Review> {
  return sendJSON<Review>(`${base}/avaliacoes/${encodeURIComponent(orderId)}/mostrar`, "POST", {});
}

export type PromoKind = "percent" | "fixed";

export interface PromoInput {
  code: string;
  kind: PromoKind;
  percentBps?: number;
  valueCents?: number;
  firstOrderOnly?: boolean;
  minItemsCents?: number;
  validFrom?: string;
  validUntil?: string;
  maxUses?: number;
  // Maior que zero: o cupom vale só nos SKUs que chegaram à loja pela primeira vez há
  // menos dessas horas. Zero ou ausente: loja toda.
  novidadesHoras?: number;
  active: boolean;
  notes?: string;
}

export interface Promo extends PromoInput {
  createdAt: string;
  updatedAt: string;
  uses: number;
  discountBRL: number;
  revenueBRL: number;
}

export interface ConsentSummary {
  ativos: number;
  sairam: number;
  anterioresForaDaLista: number;
}

export function getConsentSummary(): Promise<ConsentSummary> {
  return getJSON<ConsentSummary>(`${base}/consents/summary`, adminHeaders());
}

export function leaveConsent(telefone: string): Promise<{ ok: boolean }> {
  return sendJSON<{ ok: boolean }>(`${base}/consents/leave`, "POST", { telefone }, adminHeaders());
}

export function listPromos(): Promise<{ promos: Promo[] }> {
  return getJSON<{ promos: Promo[] }>(`${base}/promos`);
}

export function createPromo(p: PromoInput): Promise<Promo> {
  return sendJSON<Promo>(`${base}/promos`, "POST", p);
}

export function updatePromo(code: string, p: Partial<PromoInput>): Promise<Promo> {
  return sendJSON<Promo>(`${base}/promos/${encodeURIComponent(code)}`, "PUT", p);
}

export async function deletePromo(code: string): Promise<void> {
  const res = await fetch(`${base}/promos/${encodeURIComponent(code)}`, { method: "DELETE" });
  if (!res.ok) {
    throw await requestError(res);
  }
}

export function getQuote(
  q: string,
  limit = 25,
  kind?: "sealed",
  game?: string,
): Promise<{ fxRate: number; matches: QuoteMatch[] }> {
  const params = gp(new URLSearchParams({ q, limit: String(limit) }));
  if (kind) {
    params.set("kind", kind);
  }
  if (game) {
    params.set("game", game);
  }
  return getJSON<{ fxRate: number; matches: QuoteMatch[] }>(
    `${base}/trades/quote?${params.toString()}`,
  );
}

export interface GamePortfolio {
  game: GameInfo;
  summary: PortfolioSummary;
}

export interface AllPortfolioResponse {
  targetPct: number;
  total: PortfolioSummary;
  games: GamePortfolio[];
  // Accessories belong to no game, so they are counted once, outside the games.
  accessories?: PortfolioSummary;
}

export function getAllPortfolio(pct: number): Promise<AllPortfolioResponse> {
  return getJSON<AllPortfolioResponse>(`${base}/portfolio/all?pct=${pct}`);
}

export interface ImportDeal {
  game: string;
  set: string;
  number: string;
  name: string;
  tcgName: string;
  rarity: string;
  variant: string;
  ligaUrl: string;
  tcgUrl: string;
  productId: number;
  costUSD: number;
  costBRL: number;
  floorBRL: number;
  sellBRL: number;
  profitBRL: number;
  marginPct: number;
  sellers: number;
  floorCopies: number;
  supply: number;
  ownQty: number;
  ownPriceBRL: number;
  usListings: number;
  usQty: number;
  usVariants: number;
  usLive: boolean;
  trackingDate: string;
}

export interface ImportsGame {
  game: GameInfo;
  ready: boolean;
  fxRate: number;
  updatedAt: string;
  trackingDate: string;
  sets: number;
}

export interface ImportsResponse {
  games: ImportsGame[];
  count: number;
  deals: ImportDeal[];
}

export type ImportSort = "profit" | "margin";

export interface ImportFilters {
  games: string[];
  minSellers: number;
  minUSD: number;
  minProfit: number;
  sort: ImportSort;
  limit: number;
}

export interface FloorStore {
  storeId: number;
  storeName: string;
  qty: number;
}

export interface ExportDeal {
  game: string;
  set: string;
  number: string;
  name: string;
  tcgName: string;
  rarity: string;
  variant: string;
  ligaUrl: string;
  tcgUrl: string;
  productId: number;
  costBRL: number;
  costUSD: number;
  sellUSD: number;
  sellBRL: number;
  profitUSD: number;
  profitBRL: number;
  marginPct: number;
  score: number;
  floorCopies: number;
  sellers: number;
  supply: number;
  ownQty: number;
  ownPriceBRL: number;
  floorStores: FloorStore[];
  usListings: number;
  usQty: number;
  usVariants: number;
  suggestedQty: number;
  usLive: boolean;
  trackingDate: string;
}

export interface ExportsResponse {
  games: ImportsGame[];
  count: number;
  exports: ExportDeal[];
}

export type ExportSort = "score" | "profit" | "margin" | "copies";

export interface ExportFilters {
  games: string[];
  minSellers: number;
  minUSListings: number;
  minUSD: number;
  minProfit: number;
  sort: ExportSort;
  limit: number;
}

export function getExports(f: ExportFilters): Promise<ExportsResponse> {
  const params = new URLSearchParams({
    direction: "export",
    games: f.games.join(","),
    minSellers: String(f.minSellers),
    minUSListings: String(f.minUSListings),
    minUSD: String(f.minUSD),
    minProfit: String(f.minProfit),
    sort: f.sort,
    limit: String(f.limit),
  });
  return getJSON<ExportsResponse>(`${base}/imports?${params.toString()}`);
}

export interface JpLang {
  floorBRL: number;
  copies: number;
  sold: number;
}

export type JpWestStatus = "ok" | "missing" | "unreleased" | "untracked";

export interface JpImportRow {
  set: string;
  setName: string;
  era: string;
  number: number;
  rarity: string;
  name: string;
  nameJP: string;
  yen: number;
  costBRL: number;
  stock: number;
  cardRushURL: string;
  ligaURL: string;
  jp: JpLang;
  west: string;
  westNumber: number;
  westURL: string;
  westStatus: JpWestStatus;
  pt: JpLang;
  en: JpLang;
  realBRL: number;
  realX: number;
}

export interface JpImportSet {
  jp: string;
  name: string;
  era: string;
  west: string[] | null;
}

export interface JpImportResponse {
  capturedAt: string;
  fxJPYBRL: number;
  trackingDate: string;
  sets: JpImportSet[];
  count: number;
  rows: JpImportRow[];
}

export function getJpImport(): Promise<JpImportResponse> {
  return getJSON<JpImportResponse>(`${base}/jp-import`);
}

export function getImports(f: ImportFilters): Promise<ImportsResponse> {
  const params = new URLSearchParams({
    games: f.games.join(","),
    minSellers: String(f.minSellers),
    minUSD: String(f.minUSD),
    minProfit: String(f.minProfit),
    sort: f.sort,
    limit: String(f.limit),
  });
  return getJSON<ImportsResponse>(`${base}/imports?${params.toString()}`);
}

async function sendJSON<T>(
  url: string,
  method: string,
  body: unknown,
  headers?: Record<string, string>,
): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw await requestError(res);
  }
  return readJSON<T>(res);
}

// Gravação de formulário: com o código do formulário, tentar de novo não grava em dobro.
function sendForm<T>(url: string, body: unknown, code: FormCode): Promise<T | null> {
  return code.send(`${url} ${JSON.stringify(body)}`, (headers) => sendJSON<T>(url, "POST", body, headers));
}

export function listQuotes(): Promise<{ quotes: Quote[] }> {
  return getJSON<{ quotes: Quote[] }>(`${base}/quotes?${gp(new URLSearchParams()).toString()}`);
}

export function createQuote(q: Omit<Quote, "id" | "createdAt" | "updatedAt">): Promise<Quote> {
  return sendJSON<Quote>(`${base}/quotes?${gp(new URLSearchParams()).toString()}`, "POST", q);
}

export function updateQuote(id: string, q: Omit<Quote, "id" | "createdAt" | "updatedAt">): Promise<Quote> {
  return sendJSON<Quote>(`${base}/quotes/${id}?${gp(new URLSearchParams()).toString()}`, "PUT", q);
}

export async function deleteQuote(id: string): Promise<void> {
  const res = await fetch(`${base}/quotes/${id}?${gp(new URLSearchParams()).toString()}`, { method: "DELETE" });
  if (!res.ok) {
    throw await requestError(res);
  }
}

export interface ListingInput {
  id: string;
  askBRL: number;
  listed: boolean;
  imageURL: string;
  featured: boolean;
  cardBRL?: number;
  shipsFrom?: string;
}

export interface Kit {
  id: string;
  sku: string;
  baseSKU: string;
  units: number;
  askBRL: number;
  cardBRL?: number;
  listed: boolean;
  tradeIDs: string[];
}

export interface KitInput {
  tradeID: string;
  units: number;
  askBRL: number;
  cardBRL: number;
  listed: boolean;
}

export type KitPatch = Partial<Pick<Kit, "askBRL" | "cardBRL" | "listed">>;

export async function getKits(): Promise<Kit[]> {
  const res = await getJSON<{ kits: Kit[] }>(`${base}/kits?${gp(new URLSearchParams()).toString()}`);
  return res.kits;
}

export function createKit(input: KitInput): Promise<Kit> {
  return sendJSON<Kit>(`${base}/kits?${gp(new URLSearchParams()).toString()}`, "POST", input);
}

export function updateKit(id: string, patch: KitPatch): Promise<Kit> {
  return sendJSON<Kit>(`${base}/kits/${encodeURIComponent(id)}`, "PUT", patch);
}

export async function deleteKit(id: string): Promise<void> {
  const res = await fetch(`${base}/kits/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!res.ok) {
    throw await requestError(res);
  }
}

export interface PackLink {
  id: string;
  game: string;
  parentSKU: string;
  childSKU: string;
  units: number;
  parentName: string;
  childName: string;
  parentIDs: string[];
  childIDs: string[];
  parentQty: number;
  childQty: number;
}

export interface PackLinkInput {
  parentTradeID: string;
  childTradeID: string;
  units: number;
}

export interface PackOpenInput {
  qty: number;
  units?: number;
  childName?: string;
}

// O conteúdo depois da abertura, e o vínculo usado na conta.
export interface PackOpened {
  child: Trade;
  link: Pick<PackLink, "units">;
}

export async function getPacks(game = getGame()): Promise<PackLink[]> {
  const res = await getJSON<{ packs: PackLink[] }>(`${base}/packs?${new URLSearchParams({ game }).toString()}`);
  return res.packs;
}

export function createPack(input: PackLinkInput): Promise<PackLink> {
  return sendJSON<PackLink>(`${base}/packs?${gp(new URLSearchParams()).toString()}`, "POST", input);
}

export async function deletePack(id: string): Promise<void> {
  const res = await fetch(`${base}/packs/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!res.ok) {
    throw await requestError(res);
  }
}

export function openPack(tradeID: string, input: PackOpenInput, code: FormCode, game = getGame()): Promise<PackOpened | null> {
  return sendForm<PackOpened>(
    `${base}/trades/${encodeURIComponent(tradeID)}/open?${new URLSearchParams({ game }).toString()}`,
    input,
    code,
  );
}

// setListings persists storefront state (asking price + listed flag) for one or
// more holdings of the active game in a single batch write.
export function setListings(items: ListingInput[]): Promise<{ updated: number }> {
  return sendJSON<{ updated: number }>(
    `${base}/trades/listings?${gp(new URLSearchParams()).toString()}`,
    "POST",
    { items },
  );
}

export interface LigaInput {
  id: string;
  ligaListed: boolean;
  ligaQty: number;
  ligaPriceBRL: number;
}

// setLigaState records which holdings are registered on the LigaMagic store. It
// writes different columns than setListings, so a flag toggle never touches the
// asking price.
export function setLigaState(items: LigaInput[]): Promise<{ updated: number }> {
  return sendJSON<{ updated: number }>(
    `${base}/trades/liga?${gp(new URLSearchParams()).toString()}`,
    "POST",
    { items },
  );
}

export function createTrade(t: Partial<Trade>, game: string | undefined, code: FormCode): Promise<Trade | null> {
  const params = gp(new URLSearchParams());
  if (game) {
    params.set("game", game);
  }
  return sendForm<Trade>(`${base}/trades?${params.toString()}`, t, code);
}

export type TradeKindInput = Trade["kind"] | "single";

export type TradePatch = Partial<
  Omit<Trade, "id" | "kind" | "status" | "orderShippingBRL" | "createdAt" | "updatedAt">
> & {
  kind?: TradeKindInput;
  // G332: confirma a troca de código depois do aviso. Não é campo do lote.
  confirmRename?: boolean;
};

export function updateTrade(id: string, t: TradePatch, game?: string): Promise<Trade> {
  const params = gp(new URLSearchParams());
  if (game) {
    params.set("game", game);
  }
  return sendJSON<Trade>(`${base}/trades/${id}?${params.toString()}`, "PUT", t);
}

// markTradeDelivered marca um lote como entregue pela rota estreita: só marca,
// nunca desmarca, e mantém a data da primeira entrega (lote 178).
export function markTradeDelivered(id: string, game?: string): Promise<Trade> {
  const params = gp(new URLSearchParams());
  if (game) {
    params.set("game", game);
  }
  return sendJSON<Trade>(`${base}/trades/${id}/delivered?${params.toString()}`, "POST", {});
}

export interface SellTradeInput {
  qty: number;
  sellPrice: number;
  sellCurrency: "BRL" | "USD";
  sellDate?: string;
  buyer?: string;
  channel?: SaleChannel;
  writeOff?: WriteOffReason;
  // Confirma a venda de item que um pedido do site reserva (lote 151).
  sellReserved?: boolean;
}

// CounterSale é o item vendido; siteOrders, os pedidos do site que ficaram com a nota de
// item vendido no balcão.
export type CounterSale = Trade & { siteOrders?: number[] };

export function sellTrade(id: string, sale: SellTradeInput, game: string | undefined, code: FormCode): Promise<CounterSale | null> {
  const params = gp(new URLSearchParams());
  if (game) {
    params.set("game", game);
  }
  return sendForm<CounterSale>(`${base}/trades/${id}/sell?${params.toString()}`, sale, code);
}

export function unsellTrade(id: string, game?: string): Promise<Trade> {
  const params = gp(new URLSearchParams());
  if (game) {
    params.set("game", game);
  }
  return sendJSON<Trade>(`${base}/trades/${id}/unsell?${params.toString()}`, "POST", {});
}

// G1331: "devolver" põe as unidades de volta no estoque; "duplicada" apaga o lançamento sem
// devolver. A venda fica registrada como cancelada; already diz que já estava cancelada.
export type CancelOption = "devolver" | "duplicada";

export interface CancelSaleResult {
  cancellation: { saleID: string; option: CancelOption; reason: string; by?: string; at: string };
  restored?: Trade;
  already: boolean;
}

export function cancelSale(
  id: string,
  input: { option: CancelOption; reason: string; by?: string },
  game?: string,
): Promise<CancelSaleResult> {
  const params = gp(new URLSearchParams());
  if (game) {
    params.set("game", game);
  }
  return sendJSON<CancelSaleResult>(`${base}/trades/${id}/cancel?${params.toString()}`, "POST", input);
}

// CancellationRow é uma venda cancelada (G1331), com o jogo do livro e a venda como estava.
export interface CancellationRow {
  saleID: string;
  option: CancelOption;
  reason: string;
  by?: string;
  at: string;
  sale: Trade;
  restoredID?: string;
  game: string;
  gameName: string;
}

// listCancellations lê as vendas canceladas de todos os livros, da mais nova à mais velha.
export function listCancellations(): Promise<{ cancellations: CancellationRow[] }> {
  return getJSON<{ cancellations: CancellationRow[] }>(`${base}/trades/cancellations`);
}

export function moveTrade(id: string, from: string, to: string): Promise<Trade> {
  return sendJSON<Trade>(`${base}/trades/${id}/move?${gp(new URLSearchParams()).toString()}`, "POST", { from, to });
}

export async function deleteTrade(id: string, game?: string): Promise<void> {
  const params = gp(new URLSearchParams());
  if (game) {
    params.set("game", game);
  }
  const res = await fetch(`${base}/trades/${id}?${params.toString()}`, { method: "DELETE" });
  if (!res.ok) {
    throw await requestError(res);
  }
}

export async function uploadTradePhotos(id: string, photos: Blob[], game?: string): Promise<Trade> {
  const params = gp(new URLSearchParams());
  if (game) {
    params.set("game", game);
  }
  const form = new FormData();
  for (const photo of photos) {
    form.append("photo", photo, "photo.jpg");
  }
  const res = await fetch(`${base}/trades/${id}/photo?${params.toString()}`, { method: "POST", body: form });
  if (!res.ok) {
    throw await requestError(res);
  }
  return readJSON<Trade>(res);
}

// A foto que já está no painel, para mandar de novo como arquivo de outro lote.
export async function getItemPhoto(url: string): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new ApiError(res.status, "A foto do outro lote não abriu.");
  }
  return res.blob();
}

export async function deleteTradePhoto(id: string, url: string, game?: string): Promise<Trade> {
  const params = gp(new URLSearchParams({ url }));
  if (game) {
    params.set("game", game);
  }
  const res = await fetch(`${base}/trades/${id}/photo?${params.toString()}`, { method: "DELETE" });
  if (!res.ok) {
    throw await requestError(res);
  }
  return readJSON<Trade>(res);
}

// A buy order (compra) is business-wide: one order from a seller routinely mixes
// games, so it lives outside the game switcher and its items point back at it.
export interface Purchase {
  id: string;
  date: string;
  store?: string;
  shippingBRL?: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseItem extends TradeView {
  game: string;
  gameName: string;
}

export interface PurchaseView extends Purchase {
  items: PurchaseItem[];
  units: number;
  itemsCostBRL: number;
  totalBRL: number;
  sold: number;
  proceedsBRL: number;
}

export interface PurchasesResponse {
  purchases: PurchaseView[];
  // Items bought before orders existed, or logged straight into a portfolio.
  unassigned: PurchaseItem[];
}

export interface ItemRef {
  id: string;
  game: string;
}

export function listPurchases(): Promise<PurchasesResponse> {
  return getJSON<PurchasesResponse>(`${base}/purchases`);
}

export function createPurchase(p: Partial<Purchase>, code: FormCode): Promise<Purchase | null> {
  return sendForm<Purchase>(`${base}/purchases`, p, code);
}

export function updatePurchase(id: string, p: Partial<Purchase>): Promise<Purchase> {
  return sendJSON<Purchase>(`${base}/purchases/${id}`, "PUT", p);
}

export interface DeliveredCount {
  marked: number;
  already: number;
  skipped: number;
}

// markPurchaseDelivered marca todos os lotes da compra, em todos os jogos e nos
// acessórios, inclusive boosters de caixa aberta. Só marca, nunca desmarca.
export function markPurchaseDelivered(id: string): Promise<DeliveredCount> {
  return sendJSON<DeliveredCount>(`${base}/purchases/${id}/delivered`, "POST", {});
}

// deletePurchase refuses while the order still has items — the server answers 409
// so that deleting an order can never read as a way to delete stock.
export async function deletePurchase(id: string): Promise<void> {
  const res = await fetch(`${base}/purchases/${id}`, { method: "DELETE" });
  if (!res.ok) {
    throw await requestError(res);
  }
}

// addPurchaseItem creates the item in the ledger of the game given, already tied
// to the order. Accessories are routed to the shared ledger by their kind, so the
// game sent for them does not matter.
export function addPurchaseItem(id: string, game: string, t: Partial<Trade>, code: FormCode): Promise<Trade | null> {
  return sendForm<Trade>(`${base}/purchases/${id}/items?game=${encodeURIComponent(game)}`, t, code);
}

export function attachPurchaseItems(id: string, items: ItemRef[]): Promise<{ updated: number }> {
  return sendJSON<{ updated: number }>(`${base}/purchases/${id}/attach`, "POST", { items });
}

export function detachPurchaseItems(items: ItemRef[]): Promise<{ updated: number }> {
  return sendJSON<{ updated: number }>(`${base}/purchases/detach`, "POST", { items });
}

// Merging only works inside one ledger, so the game says which one: holdings of a
// game merge with holdings of that game, accessories with accessories.
export function mergeTrades(ids: string[], game?: string): Promise<Trade> {
  const params = gp(new URLSearchParams());
  if (game) {
    params.set("game", game);
  }
  return sendJSON<Trade>(`${base}/trades/merge?${params.toString()}`, "POST", { ids });
}

// Expenses are business-wide (frete, embalagens, aluguel…), not tied to a game,
// so the endpoints take no ?game= param. Recurring entries count every month
// from date's month until endDate's month (empty endDate = still active).
export interface Expense {
  id: string;
  date: string;
  recurring?: boolean;
  endDate?: string;
  description: string;
  category?: string;
  amountBRL: number;
  store?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export function listExpenses(): Promise<{ expenses: Expense[] }> {
  return getJSON<{ expenses: Expense[] }>(`${base}/expenses`);
}

export function createExpense(e: Partial<Expense>, code: FormCode): Promise<Expense | null> {
  return sendForm<Expense>(`${base}/expenses`, e, code);
}

export function updateExpense(id: string, e: Partial<Expense>): Promise<Expense> {
  return sendJSON<Expense>(`${base}/expenses/${id}`, "PUT", e);
}

export async function deleteExpense(id: string): Promise<void> {
  const res = await fetch(`${base}/expenses/${id}`, { method: "DELETE" });
  if (!res.ok) {
    throw await requestError(res);
  }
}

const adminTokenKey = "collecta.adminToken";

export function getAdminToken(): string {
  try {
    return localStorage.getItem(adminTokenKey) ?? "";
  } catch {
    return "";
  }
}

export function setAdminToken(token: string): void {
  try {
    if (token) {
      localStorage.setItem(adminTokenKey, token);
    } else {
      localStorage.removeItem(adminTokenKey);
    }
  } catch {
    return;
  }
}

export const unauthorizedEvent = "collecta:unauthorized";
// A pessoa entrou de novo sem recarregar a página.
export const authorizedEvent = "collecta:authorized";

function requestPath(input: RequestInfo | URL): string {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  return new URL(raw, window.location.origin).pathname;
}

export function installAdminAuth(): void {
  const native = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    if (!requestPath(input).startsWith(`${base}/`)) {
      return native(input, init);
    }
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const token = getAdminToken();
    if (token) {
      headers.set("X-Admin-Token", token);
    }
    addWriteCode(headers, init?.method ?? "GET");
    let res: Response;
    try {
      res = await native(input, { ...init, headers });
    } catch (err: unknown) {
      if (init?.signal?.aborted) {
        throw err;
      }
      throw networkError((init?.method ?? "GET") !== "GET");
    }
    if (res.status === 401) {
      window.dispatchEvent(new Event(unauthorizedEvent));
    }
    return res;
  };
}

function adminHeaders(): Record<string, string> | undefined {
  const token = getAdminToken();
  return token ? { "X-Admin-Token": token } : undefined;
}

export type OrderStatus =
  | "pending"
  | "paid"
  | "failed"
  | "expired"
  | "cancelled"
  | "oversold"
  | "shipped"
  | "delivered"
  | "refunded"
  // Pago e guardado no cofre da loja (lote 258), até o cliente pedir o envio.
  | "vault";

export interface OrderLine {
  sku: string;
  game: string;
  kind?: string;
  name: string;
  meta?: string;
  qty: number;
  unitBRL: number;
  imageURL?: string;
  tradeIDs?: string[];
  returnedTradeIDs?: string[];
  cardPriced?: boolean;
  shipsFrom?: string;
  /** Unidades soltas em cada item: um kit de 4 tem 4. */
  units?: number;
  /** Unidades soltas ainda vendidas. Ausente: o servidor não leu o estoque. */
  unitsOut?: number;
  /** Valor da linha com a parte dela no cupom, sem o frete. */
  paidBRL?: number;
  returns?: OrderReturn[];
  /** O preço com que cada parte volta à venda, na ordem em que volta. Zero: o do lote dela. */
  resale?: { units: number; askBRL: number }[];
  /** O preço do produto no site, quando alguma parte volta mais barata. */
  siteBRL?: number;
}

/** Uma devolução ao estoque de parte de uma linha. */
export interface OrderReturn {
  id: string;
  at: string;
  units: number;
  /** O pedido seguiu valendo sem estas unidades. */
  live?: boolean;
  /** O item já tinha ido para o cliente. */
  shipped?: boolean;
}

export interface OrderBuyer {
  name: string;
  email: string;
  phone: string;
  cpf: string;
}

export interface OrderAddress {
  cep: string;
  street: string;
  number: string;
  complement?: string;
  district: string;
  city: string;
  state: string;
  /** Quem recebe, quando não é quem comprou (presente). */
  recipient?: string;
}

export interface OrderShipping {
  serviceID: number;
  serviceName: string;
  company: string;
  priceBRL: number;
  deliveryDays: number;
  // Número do pedido em que este vai junto.
  joinOrder?: number;
}

export interface OrderTotals {
  itemsBRL: number;
  shippingBRL: number;
  discountBRL?: number;
  totalBRL: number;
}

export interface OrderPayment {
  preferenceID?: string;
  initPoint?: string;
  paymentID?: number;
  status?: string;
  method?: string;
  statusDetail?: string;
  attempts?: { paymentID: number; status: string; statusDetail?: string; amountBRL?: number }[];
  /** Envio do cartão pelo site que ainda pode cobrar: em andamento ou sem resposta certa. */
  siteCardOpen?: { key: string; at: string; paymentID?: number; checkedAt?: string };
}

/** De onde veio a visita que fez o pedido (cookie do site). Sem campos e com landedAt: direto. */
export interface OrderOrigin {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  fbclid?: string;
  gclid?: string;
  /** Só o domínio do site de onde a pessoa clicou. */
  referrer?: string;
  landedAt?: string;
}

/** O aviso de rastreio que falhou de vez (G719) ou que nunca vai sair (G722, sem hora em at). O servidor só manda quando vale para o código de agora. */
export interface TrackingFailure {
  code: string;
  at: string;
  reason: string;
}

/** A loja avisou o rastreio por fora (G751). O servidor só manda quando vale para o código de agora. */
export interface TrackingTold {
  code: string;
  at: string;
}

export interface Order {
  id: string;
  number: number;
  status: OrderStatus;
  lines: OrderLine[];
  buyer: OrderBuyer;
  address: OrderAddress;
  shipping: OrderShipping;
  totals: OrderTotals;
  mp: OrderPayment;
  paymentMethod?: "pix" | "card";
  trackingCode?: string;
  /** Ausente não prova que o aviso chegou: os pedidos de antes do lote 227 não guardavam a falha. */
  trackingFailure?: TrackingFailure;
  trackingToldByHand?: TrackingTold;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  paidAt: string;
  shippedAt: string;
  /** Código que o pós-venda já mandou ao cliente no WhatsApp. Ausente: nenhum aviso saiu. */
  trackingNotified?: string;
  /** Última vez que o pós-venda pegou o aviso do rastreio para mandar. "0001-…": nunca. */
  trackingNotifiedAt?: string;
  deliveredAt: string;
  stockReturnedAt?: string;
  /** Número do pedido anterior do mesmo cliente que foi pago e fez o servidor cancelar este. */
  replacedBy?: number;
  /** Número do pedido mais novo do mesmo cliente que trocou este quando ele ainda estava aberto (G497). Pode não estar pago. */
  supersededBy?: number;
  /** De onde veio a visita. Ausente: pedido de antes disto ou navegador sem o cookie. */
  origin?: OrderOrigin;
  /** Pago, mas a baixa no estoque falhou: o servidor segue tentando (G679). Some quando resolve. */
  stockPending?: { paymentID: number; since: string; lastTry: string; tries: number };
  /** Comprado para o cofre (lote 258). shipOrder: já saiu, no envio do pedido #N. */
  vault?: OrderVault;
  /** Pedido só do frete do "Enviar meu cofre", com os números que ele leva. */
  vaultShip?: { orders: number[]; shipping: OrderShipping };
  /** Pacotes da etiqueta (G841), como a cotação do frete os manda. Ausente: não vai pela transportadora. */
  packages?: OrderPackage[];
}

/** Um pacote da etiqueta: medidas em cm e peso em kg. O valor declarado sai de declaredBRL (orderPackage.ts). */
export interface OrderPackage {
  envelope: boolean;
  width: number;
  height: number;
  length: number;
  weightKG: number;
  quantity: number;
}

export interface OrderVault {
  pixBRL: number;
  until?: string;
  place?: string;
  shipOrder?: number;
  releasedAt?: string;
}

/** Um pedido guardado no cofre, como o painel mostra. */
export interface VaultOrder {
  id: string;
  number: number;
  lines: { name: string; meta?: string; kind?: string; qty: number; unitBRL: number; imageURL?: string }[];
  pixBRL: number;
  paidAt: string;
  until?: string;
  daysKept: number;
  warning?: number;
  overdue?: boolean;
  itemCount: number;
}

/** O cofre de um cliente: os pedidos ainda guardados dele. */
export interface Vault {
  collectaUserId: string;
  name: string;
  place: string;
  pixBRL: number;
  until?: string;
  daysKept: number;
  warning?: number;
  overdue?: boolean;
  orders: VaultOrder[];
}

export interface VaultList {
  vaults: Vault[];
  enabled: boolean;
  keepDays: number;
  warnDays: number[];
}

export function listVaults(): Promise<VaultList> {
  return getJSON<VaultList>(`${base}/cofres`, adminHeaders());
}

export function setVaultPlace(collectaUserId: string, place: string): Promise<{ place: string; orders: number }> {
  return sendJSON<{ place: string; orders: number }>(`${base}/cofres/local`, "PATCH", { collectaUserId, place }, adminHeaders());
}

export interface OrderPatch {
  status?: OrderStatus;
  trackingCode?: string;
  notes?: string;
}

export function listOrders(): Promise<Order[]> {
  return getJSON<Order[]>(`${base}/orders`, adminHeaders());
}

export function updateOrder(id: string, patch: OrderPatch): Promise<Order> {
  return sendJSON<Order>(`${base}/orders/${id}`, "PATCH", patch, adminHeaders());
}

/** Quantas unidades da linha voltam. out é o que a tela mostrava fora: se mudou, o servidor recusa. */
export interface ReturnChoice {
  line: number;
  units: number;
  out: number;
}

/** Sem escolha, volta tudo: só em pedido reembolsado ou cancelado. */
export function returnOrderStock(id: string, lines: ReturnChoice[] | null): Promise<Order> {
  return sendJSON<Order>(`${base}/orders/${id}/return-stock`, "POST", lines ? { lines } : {}, adminHeaders());
}

export function undoOrderReturn(id: string, returnID: string): Promise<Order> {
  return sendJSON<Order>(`${base}/orders/${id}/undo-return`, "POST", { id: returnID }, adminHeaders());
}

/** Só registra que a loja avisou por fora: nada é enviado. code é o código que a tela mostrava. */
export function markTrackingTold(id: string, code: string): Promise<Order> {
  return sendJSON<Order>(`${base}/orders/${id}/tracking-told`, "POST", { code }, adminHeaders());
}

export function undoTrackingTold(id: string, code: string): Promise<Order> {
  return sendJSON<Order>(`${base}/orders/${id}/undo-tracking-told`, "POST", { code }, adminHeaders());
}

export type ConversationState = "compose" | "draft" | "queued" | "waiting" | "active" | "human" | "closed";

export type ConversationChannel = "site" | "liga";

export interface ConversationItem {
  name: string;
  qty: number;
}

export type ConversationOutcome = "" | "declined" | "expired" | "complemented" | "skipped" | "failed";

export type ConversationRole = "customer" | "assistant" | "owner" | "system";

export type ConversationMessageStatus = "draft" | "queued" | "sent" | "failed" | "received";

export interface ConversationMessage {
  id: string;
  role: ConversationRole;
  text: string;
  at: string;
  status: ConversationMessageStatus;
  error: string;
  kind?: "offer" | "reply";
  claimedAt?: string;
}

export interface ConversationOffer {
  sku: string;
  name: string;
  meta: string;
  unitBRL: number;
  imageURL: string;
}

export interface Conversation {
  id: string;
  channel?: ConversationChannel;
  phone: string;
  name: string;
  orderID: string;
  orderNumber: number;
  pickup?: boolean;
  cancelled?: boolean;
  items?: ConversationItem[];
  state: ConversationState;
  outcome: ConversationOutcome;
  offer: ConversationOffer | null;
  pitch: string;
  opening?: string;
  sentAt: string;
  windowEndsAt: string;
  lastInboundAt: string;
  complementOrder: number;
  complementBRL: number;
  messages: ConversationMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface ConversationMetrics {
  offersSent: number;
  replies: number;
  complements: number;
  revenueBRL: number;
  pendingDrafts: number;
}

export type ConversationTransport = "cloud" | "openbot";

export interface ConversationsResponse {
  conversations: Conversation[];
  metrics: ConversationMetrics;
  transport: ConversationTransport;
  agentSeenAt?: string;
}

export function listConversations(): Promise<ConversationsResponse> {
  return getJSON<ConversationsResponse>(`${base}/conversations`, adminHeaders());
}

function conversationAction(id: string, action: string, body: object): Promise<Conversation> {
  return sendJSON<Conversation>(
    `${base}/conversations/${encodeURIComponent(id)}/${action}`,
    "POST",
    body,
    adminHeaders(),
  );
}

export function approveConversation(id: string, text?: string): Promise<Conversation> {
  return conversationAction(id, "approve", text === undefined ? {} : { text });
}

export function discardConversationDraft(id: string): Promise<Conversation> {
  return conversationAction(id, "discard", {});
}

export function replyConversation(id: string, text: string): Promise<Conversation> {
  return conversationAction(id, "reply", { text });
}

export function releaseConversation(id: string): Promise<Conversation> {
  return conversationAction(id, "release", {});
}

export function closeConversation(id: string): Promise<Conversation> {
  return conversationAction(id, "close", {});
}

export type ArenaPointKind =
  | "WELCOME"
  | "ATTENDANCE"
  | "PURCHASE"
  | "ADJUST"
  | "ENTRY_REDEEM"
  | "DUEL_STAKE"
  | "DUEL_PAYOUT"
  | "DUEL_REFUND"
  | "REVERSAL";

export type ArenaDuelStatus =
  | "INVITED"
  | "DECLINED"
  | "EXPIRED"
  | "NEGOTIATING"
  | "LOCKED"
  | "DISPUTED"
  | "SETTLED"
  | "DRAWN"
  | "CANCELLED"
  | "ANNULLED";

export type ArenaReport = "WIN" | "LOSS" | "DRAW";

export type ArenaOutcome = "CHALLENGER" | "OPPONENT" | "DRAW";

export type ArenaDuelFilter = "OPEN" | "DISPUTED" | "ALL";

export interface ArenaOverview {
  members: number;
  pending: number;
  minors: number;
  circulating: number;
  burned: number;
  duelsWeek: number;
  disputes: number;
  openEvents: number;
}

export interface ArenaGame {
  id: number;
  slug: string;
  name: string;
}

export interface ArenaPlayer {
  id: string;
  username: string;
  displayName: string;
}

export interface ArenaPending extends ArenaPlayer {
  arenaStatus: string;
  arenaMinor: boolean;
  arenaRequestedAt: string | null;
  arenaApprovedAt: string | null;
  pointsBalance: number;
  createdAt: string;
}

export interface ArenaMember extends ArenaPlayer {
  arenaStatus: "MEMBER" | "REMOVED";
  arenaMinor: boolean;
  arenaRequestedAt: string | null;
  arenaApprovedAt: string | null;
  pointsBalance: number;
  checkins: number;
}

export interface ArenaEntry {
  id: string;
  amount: number;
  kind: ArenaPointKind;
  reason: string | null;
  actor: string | null;
  createdAt: string;
  duelId: string | null;
  reversedEntryId: string | null;
  game: ArenaGame | null;
  event: { id: string; name: string } | null;
}

export interface ArenaStatement {
  entries: ArenaEntry[];
  nextCursor: string | null;
}

export interface ArenaEventBase {
  id: string;
  name: string;
  playedAt: string;
  checkinOpen: boolean;
  checkinCode: string;
  endedAt: string | null;
  game: ArenaGame;
}

export interface ArenaPodiumEntry {
  place: number;
  user: ArenaPlayer;
}

export interface ArenaEvent extends ArenaEventBase {
  createdBy: string;
  podium: ArenaPodiumEntry[];
  checkins: number;
  duels: number;
}

export interface ArenaCheckin {
  createdAt: string;
  paidWithPoints: boolean;
  place: number | null;
  user: ArenaPlayer & { arenaMinor: boolean };
}

export interface ArenaEventDetail extends ArenaEventBase {
  checkins: ArenaCheckin[];
  openDuels: number;
  disputedDuels: number;
}

export interface ArenaPodiumInput {
  first: string | null;
  second: string | null;
  third: string | null;
}

export interface ArenaEndResult {
  annulled: number;
  event: ArenaEventDetail;
}

export interface ArenaEventInput {
  gameId: number;
  name: string;
  playedAt: string;
  checkinOpen: boolean;
}

// requestId: um código por lançamento, o mesmo em toda nova tentativa dele.
export type ArenaCreditInput =
  | { kind: "PURCHASE"; userId: string; cents: number; reason: string; requestId: string }
  | { kind: "ADJUST"; userId: string; amount: number; reason: string; requestId: string };

export interface ArenaCreditEntry {
  id: string;
  amount: number;
  kind: ArenaPointKind;
  reason: string | null;
  createdAt: string;
}

export interface ArenaDuel {
  id: string;
  status: ArenaDuelStatus;
  challengerStake: number;
  opponentStake: number;
  challengerReport: ArenaReport | null;
  opponentReport: ArenaReport | null;
  outcome: ArenaOutcome | null;
  feeBurned: number;
  createdAt: string;
  lockedAt: string | null;
  settledAt: string | null;
  firstReportAt: string | null;
  resolvedBy: string | null;
  resolveReason: string | null;
  challenger: ArenaPlayer;
  opponent: ArenaPlayer;
  event: { id: string; name: string; game: { slug: string; name: string } };
}

async function arenaCall<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${base}/arena${path}`, init);
  if (!res.ok) {
    throw await requestError(res, init?.method === "POST");
  }
  return readJSON<T>(res, init?.method === "POST");
}

function arenaGet<T>(path: string, params?: URLSearchParams): Promise<T> {
  const query = params?.toString() ?? "";
  return arenaCall<T>(query ? `${path}?${query}` : path);
}

function arenaPost<T>(path: string, body: object, headers?: Record<string, string>): Promise<T> {
  return arenaCall<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function arenaID(id: string): string {
  return encodeURIComponent(id);
}

export function getArenaOverview(): Promise<ArenaOverview> {
  return arenaGet<ArenaOverview>("/overview");
}

export function listArenaGames(): Promise<ArenaGame[]> {
  return arenaGet<ArenaGame[]>("/games");
}

export function listArenaPending(): Promise<ArenaPending[]> {
  return arenaGet<ArenaPending[]>("/pending");
}

export function listArenaMembers(q: string): Promise<ArenaMember[]> {
  const params = new URLSearchParams();
  if (q.trim()) {
    params.set("q", q.trim());
  }
  return arenaGet<ArenaMember[]>("/members", params);
}

export function approveArenaMember(id: string, minor: boolean): Promise<ArenaPlayer> {
  return arenaPost<ArenaPlayer>(`/members/${arenaID(id)}/approve`, { minor });
}

export function rejectArenaMember(id: string): Promise<ArenaPlayer> {
  return arenaPost<ArenaPlayer>(`/members/${arenaID(id)}/reject`, {});
}

export function setArenaMinor(id: string, minor: boolean): Promise<ArenaPlayer> {
  return arenaPost<ArenaPlayer>(`/members/${arenaID(id)}/minor`, { minor });
}

export function removeArenaMember(id: string, reason: string): Promise<ArenaPlayer> {
  return arenaPost<ArenaPlayer>(`/members/${arenaID(id)}/remove`, { reason });
}

export function getArenaStatement(id: string, cursor?: string): Promise<ArenaStatement> {
  const params = new URLSearchParams();
  if (cursor) {
    params.set("cursor", cursor);
  }
  return arenaGet<ArenaStatement>(`/members/${arenaID(id)}/statement`, params);
}

export function listArenaEvents(): Promise<ArenaEvent[]> {
  return arenaGet<ArenaEvent[]>("/events");
}

export function createArenaEvent(input: ArenaEventInput): Promise<ArenaEventBase> {
  return arenaPost<ArenaEventBase>("/events", input);
}

export function getArenaEvent(id: string): Promise<ArenaEventDetail> {
  return arenaGet<ArenaEventDetail>(`/events/${arenaID(id)}`);
}

export function setArenaCheckin(id: string, open: boolean): Promise<ArenaEventBase> {
  return arenaPost<ArenaEventBase>(`/events/${arenaID(id)}/checkin`, { open });
}

export function endArenaEvent(id: string, podium: ArenaPodiumInput): Promise<ArenaEndResult> {
  return arenaPost<ArenaEndResult>(`/events/${arenaID(id)}/end`, podium);
}

export function creditArena(input: ArenaCreditInput, attempt: number): Promise<ArenaCreditEntry> {
  return arenaPost<ArenaCreditEntry>("/credit", input, { "X-Credit-Attempt": String(attempt) });
}

export function reverseArenaEntry(id: string, reason: string): Promise<ArenaCreditEntry> {
  return arenaPost<ArenaCreditEntry>(`/entries/${arenaID(id)}/reverse`, { reason });
}

export function listArenaDuels(status: ArenaDuelFilter): Promise<ArenaDuel[]> {
  return arenaGet<ArenaDuel[]>("/duels", new URLSearchParams({ status }));
}

export function resolveArenaDuel(id: string, outcome: ArenaOutcome, reason: string): Promise<ArenaDuel> {
  return arenaPost<ArenaDuel>(`/duels/${arenaID(id)}/resolve`, { outcome, reason });
}

export function annulArenaDuel(id: string, reason: string): Promise<ArenaDuel> {
  return arenaPost<ArenaDuel>(`/duels/${arenaID(id)}/annul`, { reason });
}

// Vitrine: campaign content of the storefront (faixa, banner da home, pop-up de
// saída), edited on the "Vitrine" screen. The site shows each piece only inside
// its dates (Goiânia).
export interface VitrineWindow {
  from?: string;
  until?: string;
}

export interface VitrinePhrase extends VitrineWindow {
  text: string;
}

export interface VitrineTier {
  label: string;
  href: string;
}

export interface VitrineImage {
  desktop: string;
  mobile: string;
  alt: string;
}

export interface VitrineBarImage extends VitrineImage, VitrineWindow {
  href: string;
}

export interface VitrineBanner extends VitrineWindow {
  title: string;
  text?: string;
  cta?: string;
  href?: string;
  tiers?: VitrineTier[];
  image?: VitrineImage;
}

export interface VitrinePopup extends VitrineWindow {
  enabled: boolean;
  sku: string;
  title: string;
  text?: string;
}

/** One slide of the home carousel: a product (photo and prices from the catalog) or uploaded art. */
export interface VitrineHeroSlide extends VitrineWindow {
  enabled: boolean;
  kind: "produto" | "imagem";
  sku?: string;
  image?: VitrineImage;
  badge?: string;
  phrase?: string;
  href?: string;
}

export interface VitrineConfig {
  phrases: VitrinePhrase[];
  barImages?: VitrineBarImage[];
  banner?: VitrineBanner;
  popups?: VitrinePopup[];
  /** Only in configs saved before the list of pop-ups; the server migrates it. */
  popup?: VitrinePopup;
  /** Carousel colours: "rosa" (pink background, blue card) or "azul" (royal background, pink card). */
  heroStyle?: "rosa" | "azul";
  heroSlides?: VitrineHeroSlide[];
  updatedAt?: string;
}

/** Uploads one art file and returns its URL (path on the server). */
export async function uploadVitrineImage(file: Blob): Promise<string> {
  const form = new FormData();
  form.append("file", file, "arte");
  const res = await fetch(`${base}/vitrine/image`, { method: "POST", body: form });
  if (!res.ok) {
    throw await requestError(res);
  }
  return (await readJSON<{ url: string }>(res)).url;
}

export function getVitrine(): Promise<VitrineConfig> {
  return getJSON<VitrineConfig>(`${base}/vitrine`);
}

export function saveVitrine(c: VitrineConfig): Promise<VitrineConfig> {
  return sendJSON<VitrineConfig>(`${base}/vitrine`, "PUT", c);
}

export interface VitrineProduct {
  sku: string;
  name: string;
  detail: string;
}

// Products on sale now, for the pop-up picker: singles, sealed, accessories and kits.
export async function listVitrineProducts(): Promise<VitrineProduct[]> {
  const data = await getJSON<{
    items: { sku: string; name: string; set?: string; number?: string; condition?: string; kind?: string; qty: number; askBRL: number }[];
    kits?: { sku: string; baseSKU: string; units: number; askBRL: number }[];
  }>(`${base}/storefront`);
  const out: VitrineProduct[] = [];
  const byBase = new Map<string, string>();
  for (const it of data.items) {
    if (it.qty <= 0) {
      continue;
    }
    byBase.set(it.sku, it.name);
    const detail = [it.kind === "sealed" ? "selado" : it.kind === "accessory" ? "acessório" : "carta", it.set, it.number, it.condition, `R$ ${it.askBRL.toFixed(2).replace(".", ",")}`]
      .filter(Boolean)
      .join(" · ");
    out.push({ sku: it.sku, name: it.name, detail });
  }
  for (const k of data.kits ?? []) {
    const name = byBase.get(k.baseSKU);
    if (name) {
      out.push({ sku: k.sku, name: `${name} · Kit ${k.units} un`, detail: `kit · R$ ${k.askBRL.toFixed(2).replace(".", ",")}` });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}
