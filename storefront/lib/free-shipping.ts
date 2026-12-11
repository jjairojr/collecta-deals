import { brl } from "@/lib/format";

/** "R$ 600" for whole reais, "R$ 599,90" otherwise. */
export function freeShippingMinLabel(minBRL: number): string {
  return Number.isInteger(minBRL) ? `R$ ${minBRL}` : brl(Math.round(minBRL * 100));
}

// The Correios stop offering PAC above a declared value (insurance = product value).
// Quoting on the live store to São Paulo (11/12/2026), PAC came back up to R$ 4.461,30
// in products and not at R$ 4.477,39. This stays a little below: nothing the store says
// about the free PAC goes past this value, except a cart whose own quote brought PAC.
export const PAC_MAX_ITEMS_BRL = 4400;

/** "R$ 4.400" */
export const PAC_MAX_LABEL = `R$ ${PAC_MAX_ITEMS_BRL.toLocaleString("pt-BR")}`;

/** Whether products worth `pixCents` (Pix price) are above what the PAC takes. */
export function abovePacLimit(pixCents: number): boolean {
  return pixCents > Math.round(PAC_MAX_ITEMS_BRL * 100);
}

/** Whether products worth `pixCents` (Pix price) ship free by PAC: from the server's
 * minimum up to the PAC limit. */
export function shipsFreeByPac(minBRL: number, pixCents: number): boolean {
  return minBRL > 0 && pixCents >= Math.round(minBRL * 100) && !abovePacLimit(pixCents);
}

/** "de R$ 600 a R$ 4.400": the products total (Pix price) that gets the free PAC. */
export function freeShippingRange(minBRL: number): string {
  return `de ${freeShippingMinLabel(minBRL)} a ${PAC_MAX_LABEL}`;
}

/** The top bar's line. The second "R$" is left out so the bar keeps the width it had:
 * at 1280px the longer text would push the buyer's name out of the screen. */
export function freeShippingBarNote(minBRL: number): string {
  return `FRETE GRATIS NO PAC DE ${freeShippingMinLabel(minBRL)} A ${PAC_MAX_LABEL.replace("R$ ", "")} (VALOR NO PIX)`;
}

/** "frete grátis no PAC para todo o Brasil em compras de R$ 600 a R$ 4.400" */
export function freeShippingSentence(minBRL: number): string {
  return `frete grátis no PAC para todo o Brasil em compras ${freeShippingRange(minBRL)}`;
}

/** The sentence above plus "(valor no Pix)", for the product page: the card price on
 * the same page can pass the minimum while the Pix price, the one that counts, does not. */
export function freeShippingProductSentence(minBRL: number): string {
  return `${freeShippingSentence(minBRL)} (valor no Pix)`;
}

/** Whether a product page priced at `priceCents` (Pix) can show the free PAC rule. */
export function pageShowsFreeShipping(minBRL: number, priceCents: number): boolean {
  return minBRL > 0 && !abovePacLimit(priceCents);
}

/** What the carriers answered for the cart: whether PAC came, and whether the items
 * quoted are the ones in the cart now. Null without a CEP, on error or on an empty quote. */
export interface PacQuote {
  pac: boolean;
  sameItems: boolean;
}

/**
 * What the cart says about the free PAC:
 *   off       the server has no free shipping
 *   above     over the PAC limit: not available
 *   quoted    over the limit, but the quote for these very items brought PAC
 *   no-pac    this CEP gets no PAC
 *   free      from the minimum to the limit
 *   missing   below the minimum
 * Over the limit only an answer for the items in the cart now counts: a smaller cart
 * may ship by PAC while this one does not.
 */
export function cartFreeShipping(
  minBRL: number,
  pixCents: number,
  quote: PacQuote | null,
): "off" | "above" | "quoted" | "no-pac" | "free" | "missing" {
  if (minBRL <= 0) {
    return "off";
  }
  if (abovePacLimit(pixCents)) {
    return quote?.pac && quote.sameItems && pixCents >= Math.round(minBRL * 100) ? "quoted" : "above";
  }
  if (quote && !quote.pac) {
    return "no-pac";
  }
  return shipsFreeByPac(minBRL, pixCents) ? "free" : "missing";
}
