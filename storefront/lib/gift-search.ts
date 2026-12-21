import type { Sealed } from "@/lib/types";

/**
 * Lote 279 (E328, E329): a busca sem resultado que é de presente.
 * - "até 50 reais", "ate 100", "presente até R$ 100": o teto de preço que o cliente escreveu.
 *   A tela mostra o guia de presentes e os selados em estoque até esse preço, do mais caro
 *   para o mais barato. O número é preço: nunca vira número de carta.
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
