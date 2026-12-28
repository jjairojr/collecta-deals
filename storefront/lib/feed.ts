import "server-only";
import { cardFeedTitle } from "@/lib/card-name";
import { sealedShortName } from "@/lib/titles";
import { loadCatalog } from "@/lib/catalog";
import { shipsFree } from "@/lib/free-shipping";
import { feedID, maker } from "@/lib/product-id";
import { listingPhotoURL } from "@/lib/photo";
import { accessoryBrand, singleSharePhoto } from "@/lib/seo";
import { absoluteURL } from "@/lib/site";
import { MAX_INSTALLMENTS, SEM_JUROS } from "@/lib/payment";
import type { Accessory, Sealed, Single } from "@/lib/types";

// One normalized catalog row, serialized by the Google Merchant (RSS) and Meta
// (CSV) routes. Both platforms want the same facts under different spellings.
export interface FeedItem {
  id: string;
  title: string;
  description: string;
  link: string;
  imageLink: string;
  price: string;
  inStock: boolean;
  // Pre-order start date (YYYY-MM-DD); in stock but shipping from that day.
  shipsFrom?: string;
  quantity: number;
  condition: "new" | "used";
  // Missing when the maker is unknown: the store is not the brand of a third-party product.
  brand?: string;
  gtin?: string;
  // Ships free on its own: the price (Pix, the lowest) reaches the
  // checkout's freeShippingMinBRL and is within the limit. Other items carry no shipping in the feed and
  // Merchant Center uses the account's shipping settings.
  freeShipping?: boolean;
  productType: string;
  googleCategory: string;
  labels: string[];
}

// Google product taxonomy paths. Worth re-checking against the current taxonomy
// revision if Merchant Center ever flags a category.
const CAT_CARDS =
  "Arts & Entertainment > Hobbies & Creative Arts > Collectibles > Collectible Trading Cards";
// 6853 na lista do Google. "Card Games" (1247) é o jogo, e não a sleeve nem o deck box.
const CAT_ACCESSORIES = "Toys & Games > Games > Card Game Accessories";

function money(cents: number): string {
  return `${(cents / 100).toFixed(2)} BRL`;
}

function clamp(s: string, max: number): string {
  const t = s.trim().replace(/\s+/g, " ");
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

// Bidding segment for Google Ads / Meta — lets cheap commons and chase cards sit
// in different campaigns without restructuring the catalog.
function priceBand(cents: number): string {
  if (cents < 2500) {
    return "ate-25";
  }
  if (cents < 10000) {
    return "25-100";
  }
  if (cents < 30000) {
    return "100-300";
  }
  return "300-mais";
}

// The /img proxy resolves art for most products and 404s for the rest: sealed
// boxes keyed by product id, and cards from a set the server has no art for yet
// (OP18, EB05 and some Japanese Pokémon in 13/12, G542). A broken image_link
// disapproves that item, so every proxy-backed product (about 60 of 730) gets
// checked once per feed build and leaves the feed while its art is missing.
// Photos from other hosts are not checked.
async function usableImage(url: string | undefined): Promise<string | null> {
  if (!url) {
    return null;
  }
  const absolute = absoluteURL(url);
  if (!url.startsWith("/img")) {
    return absolute;
  }
  try {
    const res = await fetch(absolute, { method: "HEAD" });
    return res.ok ? absolute : null;
  } catch {
    return null;
  }
}

async function singleRow(s: Single): Promise<FeedItem | null> {
  // G1097: a foto própria da carta sai pelo /foto do site, como no og:image e no JSON-LD (G1094).
  const image = await usableImage(singleSharePhoto(s));
  if (!image) {
    return null;
  }
  const numberNote = s.number ? ` (${s.number})` : "";
  const setNote = s.set ? `, set ${s.set}` : "";
  const variantNote = s.variant ? `, versão ${s.variant}` : "";
  return {
    id: feedID(s.slug),
    // G1110: o nome limpo do h1 e do Product.name, com "Carta {Jogo}", o acabamento e a condição.
    title: clamp(cardFeedTitle(s), 150),
    description: clamp(
      `Carta ${s.name}${numberNote} de ${s.gameLabel}${setNote}${variantNote}, condição ${s.condition}. Conferida uma a uma na Collecta. Pix ou cartão em até 6x${SEM_JUROS} e envio para todo o Brasil.`,
      5000,
    ),
    link: absoluteURL(`/carta/${s.slug}`),
    imageLink: image,
    price: money(s.price),
    inStock: s.qty > 0,
    quantity: s.qty,
    // Singles are pulled from packs, so they ship as `used` — which is also what
    // the product page's JSON-LD declares. Merchant Center cross-checks the feed
    // against the landing page and disapproves on a mismatch.
    condition: "used",
    brand: maker(s.game, s.gameLabel),
    productType: ["Singles", s.gameLabel, s.set].filter(Boolean).join(" > "),
    googleCategory: CAT_CARDS,
    labels: [
      s.gameLabel,
      s.set,
      s.variant ?? "",
      s.condition,
      priceBand(s.price),
    ].filter(Boolean),
  };
}

// G1453: o nome já diz o idioma ("ETB … Inglês", "Coleção 30 Anos Japonesa", "(CHN) …").
const NAMED_LANGUAGE = /japon|ingl[eê]s|portugu|chin[eê]s|\((?:ING|EN|JAP|JPN|PORT?|PT(?:-BR)?|BR|CHN)\)|\b(?:JP|EN|PT-BR|CHN)\b/i;

/** G1453: " em Inglês" no título do feed, só com o idioma conhecido e fora do nome. */
export function feedTitleLanguage(shortName: string, language: string | undefined): string {
  return language && !NAMED_LANGUAGE.test(shortName) ? ` em ${language}` : "";
}

async function sealedRow(s: Sealed): Promise<FeedItem | null> {
  const image = await usableImage(s.imageURL);
  if (!image) {
    return null;
  }
  const lang = s.language ? ` em ${s.language}` : "";
  // G1301: o nome curto do title (G1221), e não o nome do cadastro.
  const short = sealedShortName(s);
  return {
    id: feedID(s.slug),
    title: clamp(
      `${short} — ${s.format === "Booster Box" ? "Caixa de Booster " : ""}${s.gameLabel}${feedTitleLanguage(short, s.language)} lacrado`,
      150,
    ),
    description: clamp(
      `Comprar ${s.name} lacrado na Collecta: ${s.format ?? "produto selado"} de ${s.gameLabel}${lang}, com lacre original. Pix ou cartão em até ${MAX_INSTALLMENTS}x${SEM_JUROS} e envio para todo o Brasil.`,
      5000,
    ),
    link: absoluteURL(`/selado/${s.slug}`),
    // Sem a bandeira do idioma no canto (G542b); o teste acima vale para as duas.
    imageLink: absoluteURL(listingPhotoURL(s.slug, s.imageURL)!),
    price: money(s.price),
    inStock: s.qty > 0,
    shipsFrom: s.shipsFrom,
    quantity: s.qty,
    condition: "new",
    brand: maker(s.game, s.gameLabel),
    gtin: s.gtin,
    productType: ["Selados", s.gameLabel, s.set].filter(Boolean).join(" > "),
    googleCategory: CAT_CARDS,
    labels: [s.gameLabel, s.set, "lacrado", priceBand(s.price)].filter(Boolean),
  };
}

async function accessoryRow(a: Accessory): Promise<FeedItem | null> {
  const image = await usableImage(a.imageURL);
  if (!image) {
    return null;
  }
  return {
    id: feedID(a.slug),
    title: clamp(`${a.name} — Acessório TCG`, 150),
    description: clamp(
      `${a.name} — acessório para card game, produto novo, serve para qualquer jogo. Pix ou cartão em até 6x${SEM_JUROS} e envio para todo o Brasil na Collecta.`,
      5000,
    ),
    link: absoluteURL(`/acessorio/${a.slug}`),
    imageLink: image,
    price: money(a.price),
    inStock: a.qty > 0,
    quantity: a.qty,
    condition: "new",
    brand: accessoryBrand(a),
    gtin: a.gtin,
    productType: ["Acessórios", a.set].filter(Boolean).join(" > "),
    googleCategory: CAT_ACCESSORIES,
    labels: ["Acessórios", a.set, "novo", priceBand(a.price)].filter(Boolean),
  };
}

// Returns null when the backend is unreachable and loadCatalog fell back to the
// mock catalog. The routes turn that into a 503 so Merchant Center and Meta keep
// the last good fetch instead of ingesting demo products or wiping the catalog.
export async function buildFeed(): Promise<FeedItem[] | null> {
  const { singles, sealed, accessories, live, freeShippingMinBRL } = await loadCatalog();
  if (!live) {
    return null;
  }
  const ships = (it: FeedItem | null, cents: number): FeedItem | null =>
    it && shipsFree(freeShippingMinBRL, cents) ? { ...it, freeShipping: true } : it;
  const rows = await Promise.all([
    ...singles.map(async (s) => ships(await singleRow(s), s.price)),
    ...sealed.map(async (s) => ships(await sealedRow(s), s.price)),
    ...accessories.map(async (a) => ships(await accessoryRow(a), a.price)),
  ]);
  return rows.flatMap((it) => (it ? [it] : []));
}
