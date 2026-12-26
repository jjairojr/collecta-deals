import { lineCap, MAX_LINE_QTY } from "@/lib/cart-add";
import type { KitOffer } from "@/lib/types";

// Stock shown on product cards: the real count, as "RESTAM X" when it is low.
// Never "últimas unidades" or any urgency wording.
export const LOW_STOCK = 3;

export function stockLabel(qty: number): string {
  return qty > 0 && qty <= LOW_STOCK ? `RESTAM ${qty}` : `${qty} UN`;
}

// G1074: a linha perto do + quando a quantidade chega no teto. Diz só o número que
// existe, sem plural e sem urgência; nada de "últimas", nem promessa de aviso.
export function capNote(stock: number): string {
  return `Temos ${stock} no estoque.`;
}

/** No carrinho o teto pode ser o limite da linha (99), e não o estoque. */
export function cartCapNote(stock?: number): string {
  return lineCap(stock) === MAX_LINE_QTY ? "Até 99 por item." : capNote(stock ?? MAX_LINE_QTY);
}

// What one unit of a sealed product is, from its name: the catalog has no type
// field, and lib/catalog.ts formats drive titles, so they stay as they are.
// Anything not clearly a box, a booster or a blister is a plain unit.
const NOT_A_BOX = /\bcase\b|double pack|playmat|\bcarta\b|promo\b|combo de pacotes|strong pack/i;
const BLISTER = /\bblister/i;
const BOX = /\bcaixa\b|\bbox\b|\betb\b|\bbb$|treinador avan[cç]ado/i;
const BOOSTER = /^(?:\([^)]*\)\s*)?booster\b(?!\s+(?:bundle|display))/i;

function unitNoun(name: string): [one: string, many: string] {
  if (NOT_A_BOX.test(name)) return ["UNIDADE", "UNIDADES"];
  if (BLISTER.test(name)) return ["BLISTER", "BLISTERS"];
  if (BOX.test(name)) return ["CAIXA", "CAIXAS"];
  if (BOOSTER.test(name)) return ["BOOSTER", "BOOSTERS"];
  return ["UNIDADE", "UNIDADES"];
}

// The stock line of a product page: "RESTAM 579 BOOSTERS", "RESTA 1 CAIXA",
// "RESTAM 4 DE 20 CAIXAS".
export function stockLine(name: string, sealed: boolean, left: number, total: number, sold: boolean): string {
  const [one, many] = sealed ? unitNoun(name.trim()) : ["UNIDADE", "UNIDADES"];
  const verb = left === 1 ? "RESTA" : "RESTAM";
  return sold ? `${verb} ${left} DE ${total} ${total === 1 ? one : many}` : `${verb} ${left} ${left === 1 ? one : many}`;
}

// G1199: o selo do estoque em cima da foto do selado, no celular: "RESTAM 580", "RESTA 1".
// Só o número que existe, sem urgência. Sem estoque, nada.
export function photoStockLabel(left: number): string {
  return left > 0 ? `${left === 1 ? "RESTA" : "RESTAM"} ${left}` : "";
}

// The kit a link asks for (?kit=10): the number of units, or 0.
export function kitFromSearch(search: string): number {
  const raw = new URLSearchParams(search).get("kit") ?? "";
  return /^[1-9]\d{0,2}$/.test(raw) ? Number(raw) : 0;
}

// G834: what a ?kit=N link opens. The kit of N when it exists and the stock fits
// it (as before). When the store does not offer that kit right now (the Christmas
// price hides it until 25/12, internal/api/price_actions.go kitOnSale), N single
// units instead, cut by the stock and by the line limit. Price is the page's own.
// null leaves the page as it is: one unit, no kit.
export type KitLinkPick = { kitSKU: string } | { qty: number } | null;

export function kitLinkPick(
  units: number,
  item: { soldOut?: boolean; stockLeft: number; kits?: KitOffer[] },
): KitLinkPick {
  if (units <= 0 || item.soldOut) return null;
  const kit = item.kits?.find((k) => k.units === units);
  if (kit) {
    return Math.floor(item.stockLeft / kit.units) > 0 ? { kitSKU: kit.sku } : null;
  }
  const qty = Math.min(units, lineCap(item.stockLeft));
  return qty > 1 ? { qty } : null;
}
