import "server-only";
import { comRepeticao } from "@/lib/backend";
import { promoOf } from "@/lib/promo";
import {
  CATALOG,
  SEALED,
  buildSingleDetail,
  buildSealedDetail,
  buildAccessoryDetail,
  curatedSingle,
  sealedBySlug,
} from "@/lib/mock";
import { kitStock, kitToCartLine, sealedToCartLine, singleToCartLine } from "@/lib/cart-lines";
import { gameSurface } from "@/lib/games";
import { ownPhotoURL } from "@/lib/photo";
import { promisedDate } from "@/lib/preorder";
import { SEALED_LANGUAGE } from "@/lib/sealed-language";
import { renamedSealed } from "@/lib/sealed-names";
import { setCode, setsOf } from "@/lib/sets";
import { newestItemDate } from "@/lib/sitemap-dates";
import LEGACY_SLUGS from "@/lib/legacy-slugs.json";
import LEGACY_SOLD from "@/lib/legacy-sold.json";
import type {
  Accessory,
  AccessoryDetail,
  CartLine,
  CartPrice,
  Game,
  KitOffer,
  Sealed,
  SealedDetail,
  Single,
  SingleDetail,
} from "@/lib/types";
import { nameTies } from "@/lib/card-name";
import { isGradedCondition } from "@/lib/grade";

// Shape of one item from the Go backend's GET /api/storefront (see
// internal/api/storefront.go). Prices are in reais; there is no slug/language.
interface RawItem {
  sku?: string;
  slug?: string;
  game: string;
  gameLabel: string;
  kind?: string;
  number: string;
  name: string;
  set: string;
  variant?: string;
  condition?: string;
  qty: number;
  productID?: number;
  imageURL?: string;
  askBRL: number;
  askUSD?: number;
  cardBRL?: number;
  wasBRL?: number;
  promo?: string;
  shipsFrom?: string;
  featured?: boolean;
  addedAt?: string;
  /** G1024: a última mudança que aparece no site (RFC3339). Ausente em lote antigo. */
  siteChangedAt?: string;
  noArt?: boolean;
  gtin?: string;
  // G1035: endereços antigos de um acessório que já foi de outra lista.
  formerSlugs?: unknown;
}

const legacySold: RawItem[] = LEGACY_SOLD;

interface RawResponse {
  fxRate: number;
  count: number;
  artVersion?: string;
  items: RawItem[];
  soldOut?: RawItem[];
  kits?: RawKit[];
  freeShippingMinBRL?: number;
  freeShippingSKU?: string;
  freeShippingQty?: number;
  pixInSite?: boolean;
  cardInSite?: boolean;
}

interface RawKit {
  sku: string;
  baseSKU: string;
  units: number;
  askBRL: number;
  cardBRL?: number;
}

function withKits<T extends Sealed | Accessory>(products: T[], raw: RawKit[]): T[] {
  const byBase = new Map<string, KitOffer[]>();
  for (const k of raw) {
    const offer: KitOffer = {
      sku: k.sku,
      units: k.units,
      price: Math.round(k.askBRL * 100),
      cardPrice: k.cardBRL ? Math.round(k.cardBRL * 100) : undefined,
    };
    byBase.set(k.baseSKU, [...(byBase.get(k.baseSKU) ?? []), offer]);
  }
  return products.map((p) => {
    const kits = (byBase.get(p.sku) ?? [])
      .filter((k) => k.units > 1 && kitStock(p.qty, k.units) > 0)
      .sort((a, b) => a.units - b.units);
    return kits.length > 0 ? { ...p, kits } : p;
  });
}

export interface SoldOut {
  singles: Single[];
  sealed: Sealed[];
  accessories: Accessory[];
}

export interface Catalog {
  singles: Single[];
  sealed: Sealed[];
  accessories: Accessory[];
  soldOut: SoldOut;
  redirects: Map<string, string>;
  games: Game[]; // games that have singles — home cabinets + /singles JOGO filter
  navGames: Game[]; // games with any stock (singles or sealed) — header nav
  live: boolean; // true when served by the real backend, false when mock fallback
  // Products total (reais) from which the cheapest option ships free; 0 = no free shipping. Comes
  // from the backend, so the site only promises what the checkout gives.
  freeShippingMinBRL: number;
  // The other free shipping rule: this many units of this booster (loose or in a kit) make
  // the cheapest option free. Comes from the backend (freeShippingSKU and freeShippingQty);
  // null when it does not send both, and then the site says nothing about it.
  freeShippingBooster: { sku: string; qty: number } | null;
  pixInSite: boolean;
  // O cartão é pago no próprio site, sem abrir a página do Mercado Pago.
  cardInSite: boolean;
}

/** The booster rule only when the backend sends both fields, and a count that makes sense. */
export function parseBoosterRule(sku: unknown, qty: unknown): { sku: string; qty: number } | null {
  if (typeof sku !== "string" || sku === "" || typeof qty !== "number" || !Number.isInteger(qty) || qty < 2) {
    return null;
  }
  return { sku, qty };
}

function slugify(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function slugFor(it: RawItem): string {
  if (it.slug) {
    return it.slug;
  }
  return slugify(
    [it.game, it.name, it.number, it.variant, it.condition]
      .filter(Boolean)
      .join("-"),
  );
}

// The stock key the backend sells by. A backend from before checkout sends
// none; grouping by the URL slug then keeps the catalog whole (checkout itself
// is off until that backend ships).
function skuFor(it: RawItem): string {
  return it.sku ?? `legacy|${slugFor(it)}`;
}

// Proxied art is cached for a day at every layer (Next data cache, Vercel CDN,
// browser), and the Next data cache outlives deploys. Stamping the URL with the
// backend's art version (its image cache's write time) and the deployment makes
// a corrected print show up as soon as either side changes, instead of whenever
// the caches happen to expire.
const DEPLOY_VERSION = (
  process.env.VERCEL_DEPLOYMENT_ID ??
  process.env.VERCEL_GIT_COMMIT_SHA ??
  "dev"
).slice(0, 12);

function artVersion(backend: string | undefined): string {
  return backend ? `${backend}-${DEPLOY_VERSION}` : DEPLOY_VERSION;
}

// Art URL: a seller-supplied photo when there is one, else a same-origin proxy
// to the Go card-image endpoint (keeps the backend host off the client). The
// productID goes along so the backend serves the exact print's TCGplayer art,
// falling back to the Liga page image for prints the TCG CDN has no photo for.
function resolveImage(it: RawItem, version: string): string | undefined {
  if (it.imageURL) {
    return it.imageURL;
  }
  if (!it.number || it.noArt) {
    return undefined;
  }
  const p = new URLSearchParams({ game: it.game, set: it.set, number: it.number });
  if (it.productID) {
    p.set("productID", String(it.productID));
  }
  p.set("v", version);
  return `/img?${p.toString()}`;
}

function mapItem(it: RawItem, version: string): Single {
  const condition = it.condition?.trim() || "NM";
  return {
    kind: "single",
    slug: slugFor(it),
    sku: skuFor(it),
    game: it.game,
    gameLabel: it.gameLabel,
    name: it.name,
    // "s8b" e "S8B" são a mesma coleção; a foto e o mercado continuam com a grafia do cadastro.
    set: setCode(it.set ?? ""),
    ...(it.set && setCode(it.set) !== it.set ? { recordSet: it.set } : {}),
    number: it.number,
    variant: it.variant?.trim() || undefined,
    condition,
    language: "", // backend has no language field yet
    price: Math.round(it.askBRL * 100),
    // The backend sends the card price the checkout charges (at least Pix ÷ 0,90).
    cardPrice: it.cardBRL ? Math.round(it.cardBRL * 100) : undefined,
    qty: Math.max(it.qty, 0),
    grade: isGradedCondition(condition) ? condition : undefined,
    imageURL: resolveImage(it, version),
    addedAt: it.addedAt,
    ...siteChangedOf(it),
  };
}

// G1024: a data só entra quando o servidor manda; sem ela, o item fica igual ao de antes.
function siteChangedOf(it: RawItem): { siteChangedAt?: string } {
  return it.siteChangedAt ? { siteChangedAt: it.siteChangedAt } : {};
}

// Language rides along inside the product name, at either end: "(PT-BR) Caixa
// de Booster …" and "… Booster Bundle (PT-BR)".
const SEALED_LANGS: [RegExp, string][] = [
  [/^\((ING|EN)\)|\((ING|EN)\)$/i, "Inglês"],
  [/^\((JAP|JPN)\)|\((JAP|JPN)\)$/i, "Japonês"],
  [/^\((PORT?|PT(-BR)?|BR)\)|\((PORT?|PT(-BR)?|BR)\)$/i, "Português"],
];

const LANG_ALT = "ING|EN|JAP|JPN|PORT|POR|PT-BR|PT|BR";
const LANG_TAG = new RegExp(
  `^\\s*\\((?:${LANG_ALT})\\)\\s*|\\s*\\((?:${LANG_ALT})\\)\\s*$`,
  "gi",
);

// Format label first, because a title that opens with "(PT-BR)" spends the most
// valuable characters of a search result on the Liga's internal notation — and
// the language already travels in its own field.
const SEALED_FORMATS: [RegExp, string][] = [
  [/elite trainer box|\betb\b/i, "Elite Trainer Box"],
  [/booster bundle/i, "Booster Bundle"],
  [/caixa de booster|booster box|box display/i, "Booster Box"],
  [/blister/i, "Blister"],
  [/\bdeck\b/i, "Deck"],
];

function sealedLanguage(name: string): string | undefined {
  const n = name.trim();
  for (const [re, lang] of SEALED_LANGS) {
    if (re.test(n)) {
      return lang;
    }
  }
  return undefined;
}

function stripLangTag(name: string): string {
  return name.replace(LANG_TAG, "").trim();
}

// "Caixa de Booster - Megaevolução 5 - Escuridão Absoluta" becomes
// "Booster Box Megaevolução 5 - Escuridão Absoluta": the searched term leads and
// the redundant Portuguese phrasing goes, without inventing anything.
function sealedHeadline(name: string, format: string | undefined): string {
  if (!format) {
    return name;
  }
  const matched = SEALED_FORMATS.find(([, label]) => label === format);
  if (!matched) {
    return name;
  }
  const rest = name
    .replace(matched[0], "")
    .replace(/\(\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-–—·|]+|[\s\-–—·|]+$/g, "")
    .trim();
  return rest ? `${format} ${rest}` : format;
}

function sealedFormat(name: string): string | undefined {
  for (const [re, label] of SEALED_FORMATS) {
    if (re.test(name)) {
      return label;
    }
  }
  return undefined;
}

function cleanSet(set: string): string {
  const s = set.trim();
  return /^(sealed|acessorio)$/i.test(s) ? "" : s;
}

// G1134: passada a data de envio, o item sai de pré-venda sozinho, no site todo. O servidor
// manda a data como está no painel; daqui em diante ele vale como em estoque (ou esgotado).
function liveShipsFrom(it: RawItem): string | undefined {
  return promisedDate(it.shipsFrom || undefined);
}

function mapSealed(it: RawItem, version: string): Sealed {
  const set = cleanSet(it.set);
  const shipsFrom = liveShipsFrom(it);
  const slug = slugFor(it);
  const language = sealedLanguage(it.name) ?? (/\(CHN\)/i.test(it.name) ? undefined : SEALED_LANGUAGE[slug]);
  const format = sealedFormat(it.name);
  // The slug still hashes the raw name: it is the public URL and the Merchant
  // Center product id, so cleaning the label must not move it.
  const name = stripLangTag(it.name);
  return {
    kind: "sealed",
    slug,
    sku: skuFor(it),
    game: it.game,
    gameLabel: it.gameLabel,
    name,
    format,
    headline: sealedHeadline(name, format),
    set,
    meta: [set || it.gameLabel, language].filter(Boolean).join(" · "),
    language,
    price: Math.round(it.askBRL * 100),
    cardPrice: it.cardBRL ? Math.round(it.cardBRL * 100) : undefined,
    shipsFrom,
    ...promoOf(it),
    qty: Math.max(it.qty, 0),
    badge: shipsFrom ? "PRE-VENDA" : "LACRADO",
    imageURL: ownPhotoURL(resolveImage(it, version)),
    featured: it.featured,
    addedAt: it.addedAt,
    ...siteChangedOf(it),
    gtin: it.gtin,
  };
}

// Accessories belong to no game — the backend publishes them under a neutral
// "acessorios" id — so their meta line carries the product's own set/brand when
// there is one instead of a game name.
function mapAccessory(it: RawItem, version: string): Accessory {
  const set = cleanSet(it.set);
  const shipsFrom = liveShipsFrom(it);
  return {
    kind: "accessory",
    slug: slugFor(it),
    sku: skuFor(it),
    game: it.game,
    gameLabel: it.gameLabel,
    name: it.name,
    set,
    meta: set || "Acessório",
    price: Math.round(it.askBRL * 100),
    cardPrice: it.cardBRL ? Math.round(it.cardBRL * 100) : undefined,
    shipsFrom,
    qty: Math.max(it.qty, 0),
    badge: shipsFrom ? "PRE-VENDA" : "ACESSORIO",
    imageURL: ownPhotoURL(resolveImage(it, version)),
    featured: it.featured,
    addedAt: it.addedAt,
    ...siteChangedOf(it),
    gtin: it.gtin,
  };
}

// Games for the home cabinets and the /singles JOGO filter. Counts singles only,
// since a cabinet links to the singles browse — the "N CARTAS" badge must match
// what that screen shows.
function deriveGames(items: { game: string; gameLabel: string }[]): Game[] {
  const seen = new Map<string, { label: string; count: number }>();
  for (const s of items) {
    const cur = seen.get(s.game);
    if (cur) {
      cur.count += 1;
    } else {
      seen.set(s.game, { label: s.gameLabel, count: 1 });
    }
  }
  return [...seen.entries()]
    .map(([id, { label, count }]) => ({
      id,
      name: label,
      count,
      hue: gameSurface(id),
    }))
    .sort((a, b) => b.count - a.count);
}

// Collapse the ledger rows behind one stock key (sku), summing quantity. The
// backend sells the cheapest row first, so the group shows the lowest price —
// the same number checkout will charge.
interface Product {
  slug: string;
  sku: string;
  qty: number;
  price: number;
  cardPrice?: number;
  shipsFrom?: string;
  featured?: boolean;
  addedAt?: string;
  siteChangedAt?: string;
  imageURL?: string;
  gtin?: string;
}

// The photo a group shows: the newest one a lot really has. A restock registered
// without a photo used to wipe the one already on air. A card without its own photo
// carries the print art instead, so a real photo beats it whatever the date.
function isOwnPhoto(url: string): boolean {
  return !url.startsWith("/img?");
}

interface Photo {
  url?: string;
  addedAt?: string;
}

function newestPhoto(cur: Photo, next: Photo): Photo {
  if (!cur.url || !next.url) {
    return cur.url ? cur : next;
  }
  if (isOwnPhoto(cur.url) !== isOwnPhoto(next.url)) {
    return isOwnPhoto(cur.url) ? cur : next;
  }
  return (next.addedAt ?? "") > (cur.addedAt ?? "") ? next : cur;
}

function cardOf(p: Product): number {
  return p.cardPrice ?? p.price;
}

function dedupProducts<T extends Product>(items: T[], aliases: Map<string, string>): T[] {
  const bySKU = new Map<string, { item: T; firstAdded?: string; photo: Photo; gtinAdded?: string }>();
  for (const s of items) {
    const group = bySKU.get(s.sku);
    const photo = { url: s.imageURL, addedAt: s.addedAt };
    if (!group) {
      bySKU.set(s.sku, { item: { ...s }, firstAdded: s.addedAt, photo, gtinAdded: s.addedAt });
      continue;
    }
    const cur = group.item;
    cur.qty += s.qty;
    group.photo = newestPhoto(group.photo, photo);
    cur.imageURL = group.photo.url;
    // Same for the barcode: the newest lot that has one.
    if (s.gtin && (!cur.gtin || (s.addedAt ?? "") > (group.gtinAdded ?? ""))) {
      cur.gtin = s.gtin;
      group.gtinAdded = s.addedAt;
    }
    if (cur.cardPrice !== undefined || s.cardPrice !== undefined) {
      cur.cardPrice = Math.min(cardOf(cur), cardOf(s));
    }
    cur.price = Math.min(cur.price, s.price);
    if (s.shipsFrom && (!cur.shipsFrom || s.shipsFrom > cur.shipsFrom)) {
      cur.shipsFrom = s.shipsFrom;
    }
    cur.featured = cur.featured || s.featured;
    if (s.slug !== cur.slug) {
      const older = s.addedAt && group.firstAdded && s.addedAt < group.firstAdded;
      aliases.set(older ? cur.slug : s.slug, older ? s.slug : cur.slug);
      if (older) {
        cur.slug = s.slug;
      }
    }
    if (s.addedAt && (!group.firstAdded || s.addedAt < group.firstAdded)) {
      group.firstAdded = s.addedAt;
    }
    if (s.addedAt && (!cur.addedAt || s.addedAt > cur.addedAt)) {
      cur.addedAt = s.addedAt;
    }
    // G1024: a mudança mais nova entre os lotes, comparada como hora.
    const changed = newestItemDate(cur.siteChangedAt, s.siteChangedAt);
    if (changed) {
      cur.siteChangedAt = changed;
    }
  }
  return [...bySKU.values()].map((g) => g.item);
}

function sealedKey(p: Sealed): string {
  return `${p.game}|${slugify(p.name.replace(/\blacrad[oa]\b/gi, ""))}`;
}

// O idioma que veio da lista do site (SEALED_LANGUAGE) não separa: marcado só um dos
// dois, o esgotado voltaria a aparecer ao lado do produto à venda.
function compatibleLanguage(a: Sealed, b: Sealed): boolean {
  const fromName = (p: Sealed) => (SEALED_LANGUAGE[p.slug] ? undefined : p.language);
  return !fromName(a) || !fromName(b) || a.language === b.language;
}

function retireSealedTwins(live: Sealed[], gone: Sealed[], aliases: Map<string, string>): Sealed[] {
  const kept: Sealed[] = [];
  const newestFirst = [...gone].sort((a, b) => (b.addedAt ?? "").localeCompare(a.addedAt ?? ""));
  for (const p of newestFirst) {
    const key = sealedKey(p);
    const twin = [...live, ...kept].find(
      (q) => sealedKey(q) === key && compatibleLanguage(q, p),
    );
    if (twin) {
      aliases.set(p.slug, twin.slug);
      continue;
    }
    kept.push(p);
  }
  return gone.filter((p) => kept.includes(p));
}

// G1317 e G1318: o nome da loja (lib/sealed-names.ts) entra depois dos gêmeos, que comparam o
// nome do cadastro. O endereço e o sku não mudam.
function renamed(p: Sealed): Sealed {
  const to = renamedSealed(p.slug, p.name);
  return to ? { ...p, name: to, headline: sealedHeadline(to, p.format) } : p;
}

function resolveAliases(aliases: Map<string, string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const from of aliases.keys()) {
    let to = aliases.get(from) ?? from;
    for (let hops = 0; aliases.has(to) && hops < 8; hops++) {
      to = aliases.get(to) ?? to;
    }
    out.set(from, to);
  }
  return out;
}

// Mock catalog for design work with no backend configured. It never stands in
// for a configured backend: a store page showing demo cards with demo prices
// is worse than an empty shelf, and a failed revalidation throws so Next keeps
// serving the last good page instead.
function mockCatalog(): Catalog {
  const singles = CATALOG.map((s) => ({ ...s }));
  const sealed = SEALED.map((s) => ({ ...s }));
  return {
    singles,
    sealed,
    accessories: [],
    soldOut: { singles: [], sealed: [], accessories: [] },
    redirects: new Map(),
    games: deriveGames(singles),
    navGames: deriveGames([...singles, ...sealed]),
    live: false,
    freeShippingMinBRL: 0,
    freeShippingBooster: null,
    pixInSite: false,
    cardInSite: false,
  };
}

const RETRY_STATUSES = new Set([502, 503, 504]);
const RETRY_DELAYS_MS = [2000, 5000, 10000, 20000];

async function fetchStorefront(base: string): Promise<RawResponse> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${base}/api/storefront`, {
      next: { revalidate: 60 },
    });
    if (res.ok) {
      return (await res.json()) as RawResponse;
    }
    const delay = RETRY_DELAYS_MS[attempt];
    if (!RETRY_STATUSES.has(res.status) || delay === undefined) {
      throw new Error(`storefront api ${res.status}`);
    }
    await new Promise((r) => setTimeout(r, delay));
  }
}

/** Sem a cópia de 60 segundos, numa tentativa só. Sem resposta boa, fica a cópia. */
async function fetchStorefrontNow(base: string): Promise<RawResponse> {
  try {
    const res = await fetch(`${base}/api/storefront`, {
      cache: "no-store",
      signal: AbortSignal.timeout(STOCK_TIMEOUT_MS),
    });
    const data = res.ok ? ((await res.json()) as RawResponse) : null;
    if (data?.items?.length) {
      return data;
    }
  } catch {
    // servidor fora do ar ou lento
  }
  return fetchStorefront(base);
}

export async function loadCatalog(now = false): Promise<Catalog> {
  const base = process.env.STOREFRONT_API;
  if (!base) {
    return mockCatalog();
  }
  const data = await (now ? fetchStorefrontNow(base) : fetchStorefront(base));
  const version = artVersion(data.artVersion);
  const aliases = new Map<string, string>();
  const shelf = (raw: RawItem[]) => ({
    singles: dedupProducts(
      raw.filter((it) => !it.kind).map((it) => mapItem(it, version)),
      aliases,
    ),
    sealed: dedupProducts(
      raw.filter((it) => it.kind === "sealed").map((it) => mapSealed(it, version)),
      aliases,
    ),
    accessories: dedupProducts(
      raw.filter((it) => it.kind === "accessory").map((it) => mapAccessory(it, version)),
      aliases,
    ),
  });
  const inStock = shelf(data.items ?? []);
  const sealed = withKits(inStock.sealed, data.kits ?? []);
  const accessories = withKits(inStock.accessories, data.kits ?? []);
  const gone = shelf([...(data.soldOut ?? []), ...legacySold]);
  const former = formerAccessorySlugs([...(data.items ?? []), ...(data.soldOut ?? [])]);
  const taken = new Set([...inStock.singles, ...sealed, ...accessories].map((p) => p.slug));
  const known = new Set([
    ...taken,
    ...[...gone.singles, ...gone.sealed, ...gone.accessories].map((p) => p.slug),
  ]);
  const legacy: Record<string, string> = LEGACY_SLUGS;
  const keep = (p: { slug: string }) => {
    const target = legacy[p.slug];
    return !taken.has(p.slug) && !(target && target !== p.slug && known.has(target));
  };
  // G1110: o nome limpo desempata no catálogo inteiro, no ar e esgotadas, porque as duas têm página.
  const goneSingles = gone.singles.filter(keep);
  const ties = nameTies([...inStock.singles, ...goneSingles]);
  const tied = (p: Single): Single => (ties.has(p.slug) ? { ...p, nameTie: ties.get(p.slug) } : p);
  const singles = inStock.singles.map(tied);
  const soldOut: SoldOut = {
    singles: goneSingles.map((p) => ({ ...tied(p), soldOut: true })),
    sealed: retireSealedTwins(sealed, gone.sealed.filter(keep), aliases).map((p) => ({ ...renamed(p), soldOut: true })),
    accessories: gone.accessories.filter(keep).map((p) => ({ ...p, soldOut: true })),
  };
  return {
    singles,
    sealed: sealed.map(renamed),
    accessories,
    soldOut,
    redirects: productRedirects(withFormerSlugs(resolveAliases(aliases), former), [
      ...[...singles, ...soldOut.singles].map((p) => ({ slug: p.slug, path: `/carta/${p.slug}` })),
      ...[...sealed, ...soldOut.sealed].map((p) => ({ slug: p.slug, path: `/selado/${p.slug}` })),
      ...[...accessories, ...soldOut.accessories].map((p) => ({ slug: p.slug, path: `/acessorio/${p.slug}` })),
    ]),
    games: deriveGames(singles),
    navGames: deriveGames([...singles, ...sealed]),
    live: true,
    freeShippingMinBRL: data.freeShippingMinBRL && data.freeShippingMinBRL > 0 ? data.freeShippingMinBRL : 0,
    freeShippingBooster: parseBoosterRule(data.freeShippingSKU, data.freeShippingQty),
    pixInSite: data.pixInSite === true,
    cardInSite: data.cardInSite === true,
  };
}

// Product detail. Curated mock overrides only apply when the catalog itself is
// the mock fallback — a live catalog must never serve demo products. `live`
// travels with the item so pages can noindex mock-derived content.
export function findBySku(
  catalog: Catalog,
  sku: string,
): Single | Sealed | Accessory | null {
  return (
    catalog.singles.find((c) => c.sku === sku) ??
    catalog.sealed.find((c) => c.sku === sku) ??
    catalog.accessories.find((c) => c.sku === sku) ??
    null
  );
}

function findKit(
  catalog: Catalog,
  sku: string,
): { product: Sealed | Accessory; kit: KitOffer } | null {
  for (const product of [...catalog.sealed, ...catalog.accessories]) {
    const kit = product.kits?.find((k) => k.sku === sku);
    if (kit) {
      return { product, kit };
    }
  }
  return null;
}

export async function resolveCartLines(
  lines: { sku: string; qty: number }[],
): Promise<{ lines: CartLine[]; missing: number }> {
  if (lines.length === 0) {
    return { lines: [], missing: 0 };
  }
  // Estoque de agora: o pedido que acabou de vencer ainda segurava o item na cópia (lote 242).
  const catalog = await loadCatalog(true);
  const resolved: CartLine[] = [];
  let missing = 0;
  for (const line of lines) {
    const bundle = findKit(catalog, line.sku);
    if (bundle) {
      const stock = kitStock(bundle.product.qty, bundle.kit.units);
      resolved.push({
        ...kitToCartLine(bundle.product, bundle.kit, bundle.product.qty),
        qty: Math.min(line.qty, stock),
      });
      continue;
    }
    const product = findBySku(catalog, line.sku);
    if (!product || product.qty <= 0) {
      missing += 1;
      continue;
    }
    const base = product.kind === "single" ? singleToCartLine(product) : sealedToCartLine(product, product.qty);
    resolved.push({ ...base, qty: Math.min(line.qty, product.qty) });
  }
  return { lines: resolved, missing };
}

/**
 * Sem a cópia de 60 segundos: quem pergunta está na tela de pagar. Se o servidor
 * estiver reiniciando (502, 503 ou rede), repete pela lista REPETE de lib/backend.ts.
 */
const STOCK_TIMEOUT_MS = 8000;

/**
 * Quanto há agora para cada linha do carrinho, na ordem dele. Kit e unidade do
 * mesmo produto dividem o estoque, como no servidor (internal/api/orders.go,
 * resolveLines). Item fora da loja vem com 0. Nulo quando não dá para saber.
 */
export async function cartStock(
  lines: { sku: string; qty: number }[],
): Promise<{ stock: Record<string, number>; prices: Record<string, CartPrice> } | null> {
  const base = process.env.STOREFRONT_API;
  if (!base) {
    return null;
  }
  const res = await comRepeticao("estoque-do-carrinho", "GET", "/api/storefront", () =>
    fetch(`${base}/api/storefront`, {
      cache: "no-store",
      signal: AbortSignal.timeout(STOCK_TIMEOUT_MS),
    }),
  );
  if (!res.ok) {
    return null;
  }
  const data = (await res.json()) as RawResponse;
  if (!Array.isArray(data.items) || data.items.length === 0) {
    // Loja inteira vazia é defeito do servidor, não é carrinho esgotado.
    return null;
  }
  return { stock: stockFor(lines, data), prices: pricesFor(lines, data) };
}

/**
 * G1230: o preço de hoje de cada item do carrinho, pelo mesmo cálculo do catálogo
 * (mapItem e dedupProducts): o menor Pix entre os lotes do sku e o menor cartão, que
 * é o que o servidor cobra (orders.UnitPrice e CardUnitPrice). Kit pelo próprio sku.
 * Item que saiu da loja fica de fora: o estoque já diz que esgotou. Um lote todo
 * reservado sai da lista pública, então aqui vale o preço que a página mostra.
 */
export function pricesFor(
  lines: { sku: string }[],
  data: Pick<RawResponse, "items" | "kits">,
): Record<string, CartPrice> {
  const wanted = new Set(lines.map((l) => l.sku));
  const prices: Record<string, CartPrice> = {};
  for (const it of data.items) {
    const sku = skuFor(it);
    if (!wanted.has(sku)) {
      continue;
    }
    const price = Math.round(it.askBRL * 100);
    const cardPrice = it.cardBRL ? Math.round(it.cardBRL * 100) : undefined;
    const cur = prices[sku];
    if (!cur) {
      prices[sku] = cardPrice === undefined ? { price } : { price, cardPrice };
      continue;
    }
    if (cur.cardPrice !== undefined || cardPrice !== undefined) {
      cur.cardPrice = Math.min(cur.cardPrice ?? cur.price, cardPrice ?? price);
    }
    cur.price = Math.min(cur.price, price);
  }
  for (const k of data.kits ?? []) {
    if (wanted.has(k.sku)) {
      const price = Math.round(k.askBRL * 100);
      prices[k.sku] = k.cardBRL ? { price, cardPrice: Math.round(k.cardBRL * 100) } : { price };
    }
  }
  return prices;
}

export function stockFor(
  lines: { sku: string; qty: number }[],
  data: Pick<RawResponse, "items" | "kits">,
): Record<string, number> {
  const left = new Map<string, number>();
  for (const it of data.items) {
    left.set(skuFor(it), (left.get(skuFor(it)) ?? 0) + it.qty);
  }
  const kits = new Map((data.kits ?? []).map((k) => [k.sku, k]));
  const stock: Record<string, number> = {};
  for (const { sku, qty } of lines) {
    const kit = kits.get(sku);
    const base = kit?.baseSKU ?? sku;
    const units = kit?.units ?? 1;
    const found = kitStock(Math.max(left.get(base) ?? 0, 0), units);
    stock[sku] = found;
    left.set(base, (left.get(base) ?? 0) - Math.min(qty, found) * units);
  }
  return stock;
}

// G1035: um acessório que mudou de lista traz os endereços que já teve. Cada um
// vira um caminho para o endereço novo. Um endereço antigo que ainda é de outro
// produto não muda de dono: productRedirects só leva o que não tem página. Eles
// ficam fora da cadeia de apelidos: um endereço que ainda tem página e é destino
// de outro apelido segue levando ao mesmo produto.
function formerAccessorySlugs(raw: RawItem[]): Map<string, string> {
  const former = new Map<string, string>();
  for (const it of raw) {
    if (it.kind !== "accessory" || !Array.isArray(it.formerSlugs)) {
      continue;
    }
    const to = slugFor(it);
    for (const from of it.formerSlugs) {
      if (typeof from === "string" && from !== "" && !former.has(from)) {
        former.set(from, to);
      }
    }
  }
  return former;
}

// Junta os endereços antigos aos apelidos já resolvidos. Um apelido que já existe fica.
function withFormerSlugs(resolved: Map<string, string>, former: Map<string, string>): Map<string, string> {
  for (const [from, to] of former) {
    if (!resolved.has(from)) {
      resolved.set(from, resolved.get(to) ?? to);
    }
  }
  return resolved;
}

function productRedirects(
  aliases: Map<string, string>,
  products: { slug: string; path: string }[],
): Map<string, string> {
  const pathOf = new Map(products.map((p) => [p.slug, p.path]));
  const out = new Map<string, string>();
  const add = (from: string, to: string) => {
    const path = pathOf.get(to);
    if (path && !pathOf.has(from)) {
      out.set(from, path);
    }
  };
  for (const [from, to] of aliases) {
    add(from, to);
  }
  const legacy: Record<string, string> = LEGACY_SLUGS;
  for (const [from, to] of Object.entries(legacy)) {
    add(from, aliases.get(to) ?? to);
  }
  return out;
}

export type DetailResult<T> = { item: T; live: boolean } | { redirect: string };

function findProduct<T extends { slug: string }>(live: T[], gone: T[], slug: string): T | undefined {
  return live.find((c) => c.slug === slug) ?? gone.find((c) => c.slug === slug);
}

export async function loadSingleDetail(
  slug: string,
): Promise<DetailResult<SingleDetail> | null> {
  const catalog = await loadCatalog();
  if (!catalog.live) {
    const curated = curatedSingle(slug);
    if (curated) {
      return { item: curated, live: false };
    }
  }
  const s = findProduct(catalog.singles, catalog.soldOut.singles, slug);
  if (s) {
    return { item: buildSingleDetail(s), live: catalog.live };
  }
  const redirect = catalog.redirects.get(slug);
  return redirect ? { redirect } : null;
}

export async function loadSealedDetail(
  slug: string,
): Promise<DetailResult<SealedDetail> | null> {
  const catalog = await loadCatalog();
  if (!catalog.live) {
    const curated = sealedBySlug(slug);
    if (curated) {
      return { item: curated, live: false };
    }
  }
  const s = findProduct(catalog.sealed, catalog.soldOut.sealed, slug);
  if (s) {
    return { item: buildSealedDetail(s), live: catalog.live };
  }
  const redirect = catalog.redirects.get(slug);
  return redirect ? { redirect } : null;
}

export async function loadAccessoryDetail(
  slug: string,
): Promise<DetailResult<AccessoryDetail> | null> {
  const catalog = await loadCatalog();
  const a = findProduct(catalog.accessories, catalog.soldOut.accessories, slug);
  if (a) {
    return { item: buildAccessoryDetail(a), live: catalog.live };
  }
  const redirect = catalog.redirects.get(slug);
  return redirect ? { redirect } : null;
}

export function scopeToGame(catalog: Catalog, game: string) {
  const singles = catalog.singles.filter((s) => s.game === game);
  const opts = catalog.games
    .filter((g) => g.id === game)
    .map((g) => ({ id: g.id, label: g.name }));
  const sets = setsOf(singles, game);
  return {
    singles,
    games: opts,
    navGames: opts,
    sets,
    setLabels: Object.fromEntries(sets.map((s) => [s.code, s.label])),
  };
}

/** Only the graded slabs of one game, for the /graduadas/[jogo] tab. */
export function scopeToGraded(catalog: Catalog, game: string) {
  const scope = scopeToGame(catalog, game);
  const singles = scope.singles.filter((s) => s.grade);
  const sets = setsOf(singles, game);
  return {
    ...scope,
    singles,
    sets,
    setLabels: Object.fromEntries(sets.map((s) => [s.code, s.label])),
  };
}

/** Games that have at least one graded slab in stock: they get the tab. */
export function gradedGames(catalog: Catalog): Set<string> {
  return new Set(catalog.singles.filter((s) => s.grade).map((s) => s.game));
}
