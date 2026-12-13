import { brl } from "@/lib/format";

/** The server's minimum as a label: "R$ <n>" for whole reais, "R$ <n>,<cc>" otherwise. */
export function freeShippingMinLabel(minBRL: number): string {
  return Number.isInteger(minBRL) ? `R$ ${minBRL}` : brl(Math.round(minBRL * 100));
}

// The ceiling of the free option (shipping.FreeMaxItemsBRL in the server). The Correios
// stop offering PAC above a declared value (insurance = product value): quoting on the
// live store to São Paulo (11/12/2026), PAC came back up to R$ 4.461,30 in products and
// not at R$ 4.477,39. This stays a little below, so nothing the store says about free
// shipping goes past this value.
export const PAC_MAX_ITEMS_BRL = 4400;

/** "R$ 4.400" */
export const PAC_MAX_LABEL = `R$ ${PAC_MAX_ITEMS_BRL.toLocaleString("pt-BR")}`;

/** Whether products worth `pixCents` (Pix price) are above the free shipping limit. */
export function abovePacLimit(pixCents: number): boolean {
  return pixCents > Math.round(PAC_MAX_ITEMS_BRL * 100);
}

/** Which option the checkout makes free: always the cheapest one the CEP gets
 * (applyFreeShipping in the server, lote 156; Jairo, 12/12/2026). Goes after
 * "frete grátis ...". No carrier by name: the cheapest one changes with the CEP and the cart. */
export const FREE_OPTION = "na opção mais barata";

/** Whether products worth `pixCents` (Pix price) ship free: from the server's minimum
 * up to the limit. */
export function shipsFree(minBRL: number, pixCents: number): boolean {
  return minBRL > 0 && pixCents >= Math.round(minBRL * 100) && !abovePacLimit(pixCents);
}

/** "de R$ 600 a R$ 4.400": the products total (Pix price) that ships free. */
export function freeShippingRange(minBRL: number): string {
  return `de ${freeShippingMinLabel(minBRL)} a ${PAC_MAX_LABEL}`;
}

/** The top bar's line. The second "R$" is left out because the bar is short: at 1280px
 * a longer text pushes the buyer's name out of the screen. */
export function freeShippingBarNote(minBRL: number): string {
  return `FRETE GRATIS DE ${freeShippingMinLabel(minBRL)} A ${PAC_MAX_LABEL.replace("R$ ", "")} (VALOR NO PIX)`;
}

/** The short name of the deal's booster for the seal, from its name in the catalog:
 * "Booster Coleção de 30 Anos Japonês" gives "30 Anos". Null when the name has no
 * "<n> Anos", and then the seal leaves the booster rule out instead of promising it for
 * any booster (lote 164, Jairo 12/12/2026). */
export function boosterShortName(name: string): string | null {
  const m = /\b(\d+)\s+anos\b/i.exec(name);
  return m ? `${m[1]} Anos` : null;
}

/**
 * The free shipping seal in the home hero (lote 164, G526): both rules, from the server's
 * minimum and the booster deal (quantity and which booster). Null with neither rule, and then
 * the hero keeps its "PLAYER 1 · READY" sticker.
 *   both     "Frete grátis a partir de <minimum> ou com <qty> boosters <short name>"
 *   reais    "Frete grátis a partir de <minimum>"
 *   booster  "Frete grátis com <qty> boosters <short name>"
 */
export function freeShippingBanner(minBRL: number, booster: { qty: number; name: string } | null): string | null {
  const reais = minBRL > 0 ? `a partir de ${freeShippingMinLabel(minBRL)}` : "";
  const short = booster && booster.qty > 0 ? boosterShortName(booster.name) : null;
  const boosters = booster && short ? `com ${booster.qty} boosters ${short}` : "";
  if (!reais && !boosters) {
    return null;
  }
  return `Frete grátis ${[reais, boosters].filter(Boolean).join(" ou ")}`;
}

/** "frete grátis para todo o Brasil em compras de R$ 600 a R$ 4.400: na opção mais barata" */
export function freeShippingSentence(minBRL: number): string {
  return `frete grátis para todo o Brasil em compras ${freeShippingRange(minBRL)}: ${FREE_OPTION}`;
}

/** The same with "(valor no Pix)", for the product page: the card price on the same
 * page can pass the minimum while the Pix price, the one that counts, does not. */
export function freeShippingProductSentence(minBRL: number): string {
  return `frete grátis para todo o Brasil em compras ${freeShippingRange(minBRL)} (valor no Pix): ${FREE_OPTION}`;
}

/** Whether a product page priced at `priceCents` (Pix) can show the free shipping rule. */
export function pageShowsFreeShipping(minBRL: number, priceCents: number): boolean {
  return minBRL > 0 && !abovePacLimit(priceCents);
}

/**
 * What the cart says about the free shipping, before any CEP:
 *   off       the server has no free shipping
 *   above     over the limit: no free option
 *   free      from the minimum to the limit
 *   missing   below the minimum
 */
export function cartFreeShipping(minBRL: number, pixCents: number): "off" | "above" | "free" | "missing" {
  if (minBRL <= 0) {
    return "off";
  }
  if (abovePacLimit(pixCents)) {
    return "above";
  }
  return shipsFree(minBRL, pixCents) ? "free" : "missing";
}

/** The other free shipping rule (lote 156, server fields freeShippingSKU and freeShippingQty):
 * this many units of one booster, loose or in a kit, make the cheapest option free. */
export interface BoosterDeal {
  /** The booster's SKU, the same as the server's freeShippingSKU. */
  sku: string;
  /** How many units it takes (freeShippingQty). */
  qty: number;
  /** The booster's name, for the cart. */
  name: string;
  /** Units per kit, by the kit's SKU: a kit counts all its units, as in the server. */
  kitUnits: Record<string, number>;
}

/** The deal for the site, from the server fields and the booster in stock. Without the
 * fields, or with the booster out of the catalog, there is no deal and the site says nothing. */
export function boosterDealFor(
  rule: { sku: string; qty: number } | null,
  sealed: { sku: string; name: string; kits?: { sku: string; units: number }[] }[],
): BoosterDeal | null {
  if (!rule) {
    return null;
  }
  const booster = sealed.find((p) => p.sku === rule.sku);
  if (!booster) {
    return null;
  }
  const kitUnits: Record<string, number> = {};
  for (const k of booster.kits ?? []) {
    kitUnits[k.sku] = k.units;
  }
  return { sku: rule.sku, qty: rule.qty, name: booster.name, kitUnits };
}

/** How many units of the deal's booster are in the cart, counting kits by their units. */
export function boosterUnits(deal: BoosterDeal, lines: { sku: string; qty: number }[]): number {
  let units = 0;
  for (const l of lines) {
    if (l.sku === deal.sku) {
      units += l.qty;
    } else if (deal.kitUnits[l.sku]) {
      units += l.qty * deal.kitUnits[l.sku];
    }
  }
  return units;
}

/** "Leve 3 boosters e o frete é grátis" */
export function boosterDealHeadline(qty: number): string {
  return `Leve ${qty} boosters e o frete é grátis`;
}

/** For /frete and llms: "3 unidades de <booster>, avulsas ou em kit, dão frete grátis na opção
 * mais barata" (no period). */
export function boosterDealSentence(deal: Pick<BoosterDeal, "qty" | "name">): string {
  return `${deal.qty} unidades de ${deal.name}, avulsas ou em kit, dão frete grátis ${FREE_OPTION} para o seu CEP`;
}

/** "Falta 1 booster para o frete grátis" / "Faltam 2 boosters para o frete grátis" */
export function boosterMissingNote(missing: number): string {
  return missing === 1 ? "Falta 1 booster para o frete grátis" : `Faltam ${missing} boosters para o frete grátis`;
}

/**
 * What the cart says about the booster rule, before any CEP:
 *   none      no deal, or no booster of the deal in the cart
 *   free      enough units: the cheapest option is free (up to the limit, as the other rule)
 *   missing   1 or more units, fewer than the deal asks
 */
export function cartBoosterState(
  deal: BoosterDeal | null | undefined,
  lines: { sku: string; qty: number }[],
): { state: "none" } | { state: "free" } | { state: "missing"; missing: number } {
  if (!deal) {
    return { state: "none" };
  }
  const units = boosterUnits(deal, lines);
  if (units <= 0) {
    return { state: "none" };
  }
  return units >= deal.qty ? { state: "free" } : { state: "missing", missing: deal.qty - units };
}

/** Lote 162 (G520): "Leve 3 e o frete é grátis", the short line next to the price. */
export function boosterBannerHeadline(qty: number): string {
  return `Leve ${qty} e o frete é grátis`;
}

/** Lote 162 (G520): "Mais 2 e o frete é grátis", on the booster's line in the cart. */
export function boosterMoreNote(missing: number): string {
  return `Mais ${missing} e o frete é grátis`;
}

/**
 * The line under the booster's price (lote 162, G520):
 *   none   not the deal's booster, a kit smaller than the deal, or not enough stock to reach it
 *   pick   the single unit: "Leve 3" with QUERO 3, which puts the deal's quantity in the
 *          selector (never in the cart); `done` once the selector already reaches it
 *   kit    a kit that alone reaches the deal
 */
export function pageBoosterOffer(
  boosterQty: number,
  kitUnits: number | null,
  stockCap: number,
  qty: number,
): { kind: "none" } | { kind: "pick"; done: boolean } | { kind: "kit" } {
  if (boosterQty <= 0) {
    return { kind: "none" };
  }
  if (kitUnits !== null) {
    return kitUnits >= boosterQty ? { kind: "kit" } : { kind: "none" };
  }
  if (stockCap < boosterQty) {
    return { kind: "none" };
  }
  return { kind: "pick", done: qty >= boosterQty };
}

/**
 * The note on a cart line (lote 162, G520), the same count as the summary:
 *   null   not a line of the deal's booster, or the reais rule decides (above the limit or
 *          already free), or the stock cannot reach the deal
 *   more   the loose booster's line: "Mais N" with a "+ N" button that sets the line to `to`
 *   free   enough units: "Frete grátis liberado"
 */
export function cartLineBoosterNote(
  deal: BoosterDeal | null | undefined,
  lines: { sku: string; qty: number }[],
  line: { sku: string; qty: number },
  cap: number,
  minBRL: number,
  pixCents: number,
): { kind: "more"; missing: number; to: number } | { kind: "free" } | null {
  if (!deal || (line.sku !== deal.sku && !deal.kitUnits[line.sku])) {
    return null;
  }
  const reais = cartFreeShipping(minBRL, pixCents);
  if (reais === "above" || reais === "free") {
    return null;
  }
  const state = cartBoosterState(deal, lines);
  if (state.state === "free") {
    return { kind: "free" };
  }
  if (state.state !== "missing" || line.sku !== deal.sku) {
    return null;
  }
  const to = line.qty + state.missing;
  return to <= cap ? { kind: "more", missing: state.missing, to } : null;
}
