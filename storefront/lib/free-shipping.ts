import { brl } from "@/lib/format";

/** "R$ 600" for whole reais, "R$ 599,90" otherwise. */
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
