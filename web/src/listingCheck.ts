import type { TradeView } from "./api";
import { brl2 } from "./format";
import type { RowState } from "./stockDraft";

type Listing = Pick<RowState, "askBRL" | "cardBRL" | "listed" | "shipsFrom">;
type Rows = Record<string, Listing | undefined>;

// O site não vende quando o Pix é menor que a metade do preço no cartão
// (internal/pricing, Incoherent). Muda aqui e lá juntos.
export function priceHidden(askBRL: number, cardBRL: number): boolean {
  return askBRL > 0 && cardBRL > 0 && askBRL < cardBRL * 0.5;
}

export function savedListing(t: TradeView): Listing {
  return { askBRL: t.askBRL ?? 0, cardBRL: t.cardBRL ?? 0, listed: Boolean(t.listed), shipsFrom: t.shipsFrom ?? "" };
}

export function onSite(l: Listing | undefined): boolean {
  return Boolean(l?.listed && l.askBRL > 0 && !priceHidden(l.askBRL, l.cardBRL));
}

// Estoque que o cliente não vê, pelo que está gravado.
export function offSite(trades: TradeView[]): TradeView[] {
  return trades.filter((t) => !t.realized && !onSite(savedListing(t)));
}

// Selado e acessório só têm a foto da loja. A carta usa a arte do catálogo, então quem diz
// que falta é a imagem que não abriu.
export function missingPhoto(t: TradeView, imageURL: string | undefined, artFailed: boolean): boolean {
  return artFailed || (Boolean(t.kind) && !imageURL);
}

const LANGUAGE_CODE = /\b(ing|en|jap|jpn|jp|por|port|pt|br|chn|cn|kor|kr|es)\b/;
const LANGUAGE_WORD = /\b(ingles|japones|portugues|chines|corean|espanhol)/;

// O idioma vai na variante ou entre parênteses no nome, em código, ou por extenso no nome.
// Acessório não tem.
export function missingLanguage(t: Pick<TradeView, "kind" | "name" | "variant">): boolean {
  if (t.kind === "accessory") {
    return false;
  }
  const tags = [t.variant ?? "", ...[...t.name.matchAll(/\(([^)]*)\)/g)].map((m) => m[1])];
  return !tags.some((tag) => LANGUAGE_CODE.test(plain(tag))) && !LANGUAGE_WORD.test(plain(`${t.name} ${t.variant ?? ""}`));
}

function plain(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

// A mesma chave com que o servidor junta lotes num produto só (internal/trades/sku.go).
function productKey(t: TradeView): string {
  return [t.kind || "single", t.name, t.number, t.variant, t.condition]
    .map((p) => (p ?? "").toLowerCase().split(/\s+/).filter(Boolean).join(" "))
    .join("|");
}

export interface OtherLots {
  count: number;
  askBRL: number;
  cardBRL: number;
}

// Para cada item, os outros lotes do mesmo produto à venda e o menor preço deles.
export function otherLots(trades: TradeView[], listingOf: (t: TradeView) => Listing | undefined): Map<string, OtherLots> {
  const products = new Map<string, TradeView[]>();
  for (const t of trades) {
    const key = productKey(t);
    products.set(key, [...(products.get(key) ?? []), t]);
  }
  const out = new Map<string, OtherLots>();
  for (const lots of products.values()) {
    for (const t of lots) {
      const others = lots
        .filter((o) => o.id !== t.id)
        .flatMap((o) => {
          const l = listingOf(o);
          return l && onSite(l) ? [l] : [];
        });
      if (others.length > 0) {
        const cards = others.map((l) => l.cardBRL).filter((v) => v > 0);
        out.set(t.id, {
          count: others.length,
          askBRL: Math.min(...others.map((l) => l.askBRL)),
          cardBRL: cards.length > 0 ? Math.min(...cards) : 0,
        });
      }
    }
  }
  return out;
}

export function otherLotsNote({ count, askBRL }: OtherLots): string {
  const which = count === 1 ? `outro lote a ${brl2(askBRL)}` : `outros ${count} lotes, o mais barato a ${brl2(askBRL)}`;
  return `Mesmo produto: ${which}. No site vale o menor preço e a maior data de envio.`;
}

const TIMES = 5;
const GAP_BRL = 50;
const TOKEN_COST_BRL = 1;

const changed = (a: number, b: number) => Math.round(a * 100) !== Math.round(b * 100);
const tooHigh = (price: number, base: number) => base > 0 && price > base * TIMES && price - base > GAP_BRL;

// Só o preço que a pessoa mudou neste Salvar. Tudo aqui é em reais e por unidade: o preço
// no Pix, o preço no cartão e o preço pago.
function oddPrice(t: TradeView, price: number, before: number, other: number, where: "" | " no cartão"): string | null {
  if (!(price > 0) || !changed(price, before)) {
    return null;
  }
  const cost = t.buyBRL > TOKEN_COST_BRL ? t.buyBRL : 0;
  const shown = `${brl2(price)}${where}`;
  if (cost > 0 && ((changed(price, cost) && price < cost) || tooHigh(price, cost))) {
    return `${shown}, e custou ${brl2(cost)}`;
  }
  return tooHigh(price, other) ? `${shown}, e o outro lote está a ${brl2(other)}${where}` : null;
}

export interface SaveDoubts {
  prices: { id: string; name: string; text: string }[];
  // Entram à venda neste Salvar, ainda em trânsito e sem data.
  inTransit: { id: string; name: string }[];
}

// O que perguntar antes de gravar. Só pergunta: confirmar grava o que foi digitado.
export function saveDoubts(trades: TradeView[], rows: Rows, nameOf: (t: TradeView) => string): SaveDoubts {
  const lots = otherLots(trades, (t) => rows[t.id]);
  const doubts: SaveDoubts = { prices: [], inTransit: [] };
  for (const t of trades) {
    const row = rows[t.id];
    if (!row) {
      continue;
    }
    const before = savedListing(t);
    const other = lots.get(t.id);
    const texts = [
      oddPrice(t, row.askBRL, before.askBRL, other?.askBRL ?? 0, ""),
      oddPrice(t, row.cardBRL, before.cardBRL, other?.cardBRL ?? 0, " no cartão"),
    ];
    for (const text of texts) {
      if (text) {
        doubts.prices.push({ id: t.id, name: nameOf(t), text });
      }
    }
    const promises = (l: Listing) => onSite(l) && !l.shipsFrom;
    if (!t.delivered && promises(row) && !promises(before)) {
      doubts.inTransit.push({ id: t.id, name: nameOf(t) });
    }
  }
  return doubts;
}

// Itens que ganharam preço neste Salvar e seguem ocultos.
export function pricedButHidden(trades: TradeView[], rows: Rows): TradeView[] {
  return trades.filter((t) => {
    const row = rows[t.id];
    return row && !row.listed && row.askBRL > 0 && changed(row.askBRL, t.askBRL ?? 0);
  });
}
