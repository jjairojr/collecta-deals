import type { Catalog } from "@/lib/catalog";
import { GIFT_GUIDE_SLUG, showGiftPickup } from "@/lib/gift-pickup";
import { guideBySlug, shelfProducts } from "@/lib/guides";
import { storeToday } from "@/lib/preorder";
import { isGiftSearch } from "@/lib/search";
import type { Sealed } from "@/lib/types";

/**
 * Lote 279 (E328, E329): a busca sem resultado que é de presente.
 * - "até 50 reais", "ate 100", "presente até R$ 100": o teto de preço que o cliente escreveu.
 *   A tela mostra o guia de presentes e os selados em estoque até esse preço, do mais caro
 *   para o mais barato. O número é preço: nunca vira número de carta.
 * - Até 24/12, o "Em estoque agora" abre com os 2 boosters de presente do guia e do lote 275.
 *   Some pela mesma conta da linha de retirada (showGiftPickup, lote 274).
 * O preço e o estoque vêm sempre do produto; aqui só fica o nome para achá-lo.
 */

export const UNDER_PRICE_SHOWN = 8;

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

// "1.000" e "1000" valem mil; ",90" são centavos.
const AMOUNT = String.raw`(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?`;
// "até 50", "até R$ 50", "R$ 50" e "50 reais".
const PRICE_BEFORE = new RegExp(String.raw`(?:(?<![a-z])ate\s+(?:r\$\s*)?|(?<![a-z])r\$\s*)${AMOUNT}(?![\d.,])`);
const PRICE_AFTER = new RegExp(String.raw`(?<![\d.,])${AMOUNT}\s*(?:reais|real)(?![a-z])`);

function amount(whole: string, cents?: string): number {
  return Number(whole.replace(/\./g, "")) + (cents ? Number(cents.padEnd(2, "0")) / 100 : 0);
}

/** O teto de preço do termo, em reais, ou undefined quando o termo não fala de preço. */
export function priceCap(term: string): number | undefined {
  const text = plain(term);
  const m = text.match(PRICE_BEFORE) ?? text.match(PRICE_AFTER);
  if (!m) {
    return undefined;
  }
  const cap = amount(m[1], m[2]);
  return cap > 0 ? cap : undefined;
}

const ready = (s: Sealed) => s.qty > 0 && !s.soldOut && !s.shipsFrom;

function bySlug(list: Sealed[]): Sealed[] {
  const seen = new Set<string>();
  return list.filter((s) => !seen.has(s.slug) && seen.add(s.slug));
}

/** Selados em estoque com preço até o teto (em reais), do mais caro para o mais barato, no máximo 8. */
export function underPrice(sealed: Sealed[], cap: number): Sealed[] {
  const cents = Math.round(cap * 100);
  return bySlug(sealed.filter((s) => ready(s) && s.price <= cents))
    .sort((a, b) => b.price - a.price)
    .slice(0, UNDER_PRICE_SHOWN);
}

// Os 2 de presente do guia e do lote 275, achados pelo nome no estoque.
const GIFT_LEAD: RegExp[] = [/^booster cole[cç][aã]o de 30 anos japon/i, /^booster one piece op-?18\b/i];

/**
 * O "Em estoque agora": até 24/12 abre com os boosters de presente; depois, destaques primeiro.
 * G953: pela data, não pela hora. A ordem não é texto da retirada, então segue até 23h59.
 */
export function inStockNow(sealed: Sealed[], shown: number, today: string = storeToday()): Sealed[] {
  const list = sealed.filter(ready);
  const lead = showGiftPickup(today)
    ? GIFT_LEAD.flatMap((match) => list.find((s) => match.test(s.name)) ?? [])
    : [];
  const rest = list.filter((s) => !lead.includes(s));
  return bySlug([...lead, ...rest.filter((s) => s.featured), ...rest.filter((s) => !s.featured)]).slice(0, shown);
}

/**
 * G1068: a busca de presente sem resultado ("presente", "pokemon barato", "deck pokemon iniciante")
 * mostra a prateleira do guia no lugar do "Em estoque agora". Com "até N reais" fica a regra do
 * lote 279. Com One Piece no termo, só One Piece, de R$ 60 a R$ 125. Sem nenhum
 * produto, undefined, e fica o "Em estoque agora". O preço é sempre o do produto.
 */
export const GIFT_SHELF_SHOWN = 4;

const ONE_PIECE = /\bone ?piece\b|\bone peace\b/;
// One Piece: acima de R$ 60 e até R$ 125, de qualquer idioma, do mais barato ao mais caro. Era o
// corte do guia até a G1246; o guia passou a ir até R$ 100, e o One Piece ficou como estava
// (decisão do Lead). Estoque, esgotado e envio de fora já saem antes, no ready.
const inGiftRange = (p: { price: number }) => p.price > 6000 && p.price <= 12500;

export function giftShelf(
  term: string,
  catalog: Pick<Catalog, "sealed">,
): { title: string; list: Sealed[] } | undefined {
  if (!isGiftSearch(term) || priceCap(term) !== undefined) {
    return undefined;
  }
  const shelf = guideBySlug(GIFT_GUIDE_SLUG)?.shelf;
  if (!shelf) {
    return undefined;
  }
  const sealed = catalog.sealed.filter(ready);
  const onePiece = ONE_PIECE.test(plain(term));
  const list = onePiece
    ? shelfProducts({ ...shelf, game: "onepiece", test: inGiftRange, order: undefined }, sealed, [])
    : shelfProducts(shelf, sealed, []);
  const shown = bySlug(list as Sealed[]).slice(0, GIFT_SHELF_SHOWN);
  if (shown.length === 0) {
    return undefined;
  }
  return { title: onePiece ? "Presentes de One Piece de R$\u00a060 a R$\u00a0125" : shelf.title, list: shown };
}
