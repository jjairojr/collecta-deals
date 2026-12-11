import type { TradeView } from "./api";
import { brl2, shipsFromLabel } from "./format";
import { plain } from "./search";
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

// Com o filtro ligado, a busca vazia parece dizer que o produto não existe.
export function onlyOnSiteNote(query: string, onSite: number): string {
  return `Nada fora do site com “${query}”. Há ${onSite} no site.`;
}

// Selado e acessório só têm a foto da loja. A carta usa a arte do catálogo, então quem diz
// que falta é a imagem que não abriu.
export function missingPhoto(t: TradeView, imageURL: string | undefined, artFailed: boolean): boolean {
  return artFailed || (Boolean(t.kind) && !imageURL);
}

const LANGUAGE_CODE = /\b(ing|en|jap|jpn|jp|por|port|pt|br|chn|cn|kor|kr|es)\b/;
const LANGUAGE_WORD = /\b(ingles|japones|portugues|chines|corean|espanhol)/;

// O idioma vai na variante ou entre parênteses no nome, em código, ou por extenso no nome.
// Acessório não tem. Em carta só vale no jogo vendido em vários idiomas (Pokémon): nos
// outros, quase nenhuma traz o código.
export function missingLanguage(t: Pick<TradeView, "kind" | "name" | "variant">, multiLang: boolean): boolean {
  if (t.kind === "accessory" || (!t.kind && !multiLang)) {
    return false;
  }
  const tags = [t.variant ?? "", ...[...t.name.matchAll(/\(([^)]*)\)/g)].map((m) => m[1])];
  return !tags.some((tag) => LANGUAGE_CODE.test(plain(tag))) && !LANGUAGE_WORD.test(plain(`${t.name} ${t.variant ?? ""}`));
}

export function missingLabel(photo: boolean, language: boolean): string {
  if (photo && language) {
    return "sem foto e idioma";
  }
  return photo ? "sem foto" : language ? "sem idioma" : "";
}

// A mesma chave com que o servidor junta lotes num produto só (internal/trades/sku.go).
function productKey(t: TradeView): string {
  return [t.kind || "single", t.name, t.number, t.variant, t.condition]
    .map((p) => (p ?? "").toLowerCase().split(/\s+/).filter(Boolean).join(" "))
    .join("|");
}

export interface OtherLots {
  count: number;
  // O menor e o maior preço deles, e o menor preço no cartão.
  askBRL: number;
  maxBRL: number;
  cardBRL: number;
  // O que o site usa com este item também à venda: o menor preço e a maior data entre todos.
  // Vazio quando não muda nada entre os lotes.
  site: { askBRL?: number; shipsFrom?: string };
}

// Para cada item, os outros lotes do mesmo produto à venda.
export function otherLots(trades: TradeView[], listingOf: (t: TradeView) => Listing | undefined): Map<string, OtherLots> {
  const products = new Map<string, TradeView[]>();
  for (const t of trades) {
    const key = productKey(t);
    products.set(key, [...(products.get(key) ?? []), t]);
  }
  const out = new Map<string, OtherLots>();
  for (const lots of products.values()) {
    const live = lots.flatMap((t) => {
      const l = listingOf(t);
      return l && onSite(l) ? [{ id: t.id, ...l }] : [];
    });
    const site = siteResult(live);
    for (const t of lots) {
      const others = live.filter((l) => l.id !== t.id);
      if (others.length > 0) {
        const asks = others.map((l) => l.askBRL);
        const cards = others.map((l) => l.cardBRL).filter((v) => v > 0);
        out.set(t.id, {
          count: others.length,
          askBRL: Math.min(...asks),
          maxBRL: Math.max(...asks),
          cardBRL: cards.length > 0 ? Math.min(...cards) : 0,
          site: others.length < live.length ? site : {},
        });
      }
    }
  }
  return out;
}

// A mesma regra do site (storefront/lib/catalog.ts): menor preço, maior data de envio.
function siteResult(live: Listing[]): OtherLots["site"] {
  const asks = live.map((l) => l.askBRL);
  const dates = live.map((l) => l.shipsFrom);
  const out: OtherLots["site"] = {};
  if (asks.some((v) => changed(v, asks[0]))) {
    out.askBRL = Math.min(...asks);
  }
  if (dates.some((d) => d !== dates[0])) {
    out.shipsFrom = dates.reduce((a, b) => (b > a ? b : a));
  }
  return out;
}

export function otherLotsNote({ count, askBRL, maxBRL }: OtherLots): string {
  const price = changed(askBRL, maxBRL) ? `de ${brl2(askBRL)} a ${brl2(maxBRL)}` : `a ${brl2(askBRL)}`;
  return `Mesmo produto: ${count === 1 ? "outro lote" : `outros ${count} lotes`} ${price}.`;
}

export function siteNote({ site }: OtherLots): string {
  const parts = [
    site.askBRL === undefined ? "" : brl2(site.askBRL),
    site.shipsFrom ? `envio a partir de ${shipsFromLabel(site.shipsFrom)}` : "",
  ].filter(Boolean);
  return parts.length > 0 ? `No site vale ${parts.join(" e ")}.` : "";
}

const TIMES = 5;
const GAP_BRL = 50;
const TOKEN_COST_BRL = 1;

const changed = (a: number, b: number) => Math.round(a * 100) !== Math.round(b * 100);
const tooHigh = (price: number, base: number) => base > 0 && price > base * TIMES && price - base > GAP_BRL;

type Against = { why: "cost" | "lot"; base: number };

// Só o preço que a pessoa mudou neste Salvar. Tudo aqui é em reais e por unidade: o preço
// no Pix, o preço no cartão e o preço pago.
function oddPrice(t: TradeView, price: number, before: number, other: number): Against | null {
  if (!(price > 0) || !changed(price, before)) {
    return null;
  }
  const cost = t.buyBRL > TOKEN_COST_BRL ? t.buyBRL : 0;
  if (cost > 0 && ((changed(price, cost) && price < cost) || tooHigh(price, cost))) {
    return { why: "cost", base: cost };
  }
  return tooHigh(price, other) ? { why: "lot", base: other } : null;
}

// Uma frase por item. Pix e cartão estranhos pelo mesmo custo ficam na mesma frase.
function oddText(pix: string, card: string, oddPix: Against | null, oddCard: Against | null): string {
  if (oddPix?.why === "cost" && oddCard?.why === "cost") {
    return `Pix ${pix} e cartão ${card}, e custou ${brl2(oddPix.base)}.`;
  }
  const one = (odd: Against | null, shown: string, where: string) =>
    odd &&
    `${shown}, e ${odd.why === "cost" ? "custou" : "o outro lote está a"} ${brl2(odd.base)}${odd.why === "cost" ? "" : where}.`;
  return [one(oddPix, `Pix ${pix}`, ""), one(oddCard, `Cartão ${card}`, " no cartão")].filter(Boolean).join(" ");
}

export interface SaveDoubts {
  // count é quantos preços do item estão estranhos: Pix, cartão ou os dois.
  prices: { id: string; name: string; text: string; count: number }[];
  // Entram à venda neste Salvar, sem a marca de entregue e sem data. others é quantos
  // outros lotes do mesmo produto estão à venda.
  undelivered: { id: string; name: string; others: number }[];
}

// O que perguntar antes de gravar. Só pergunta: confirmar grava o que foi digitado.
export function saveDoubts(trades: TradeView[], rows: Rows, nameOf: (t: TradeView) => string): SaveDoubts {
  const lots = otherLots(trades, (t) => rows[t.id]);
  const doubts: SaveDoubts = { prices: [], undelivered: [] };
  for (const t of trades) {
    const row = rows[t.id];
    if (!row) {
      continue;
    }
    const before = savedListing(t);
    const other = lots.get(t.id);
    const oddPix = oddPrice(t, row.askBRL, before.askBRL, other?.askBRL ?? 0);
    const oddCard = oddPrice(t, row.cardBRL, before.cardBRL, other?.cardBRL ?? 0);
    if (oddPix || oddCard) {
      doubts.prices.push({
        id: t.id,
        name: nameOf(t),
        text: oddText(brl2(row.askBRL), brl2(row.cardBRL), oddPix, oddCard),
        count: oddPix && oddCard ? 2 : 1,
      });
    }
    const promises = (l: Listing) => onSite(l) && !l.shipsFrom;
    if (!t.delivered && promises(row) && !promises(before)) {
      doubts.undelivered.push({ id: t.id, name: nameOf(t), others: other?.count ?? 0 });
    }
  }
  return doubts;
}

// A data vale para o produto todo: o site usa a maior entre os lotes.
export function dateSpreadsNote(others: number): string {
  if (others === 0) {
    return "";
  }
  return others === 1
    ? "Já há outro lote à venda. Com data, o site trata os dois como pré-venda."
    : `Já há outros ${others} lotes à venda. Com data, o site trata todos como pré-venda.`;
}

// Itens que ganharam preço neste Salvar e seguem ocultos.
export function pricedButHidden(trades: TradeView[], rows: Rows): TradeView[] {
  return trades.filter((t) => {
    const row = rows[t.id];
    return row && !row.listed && row.askBRL > 0 && changed(row.askBRL, t.askBRL ?? 0);
  });
}
