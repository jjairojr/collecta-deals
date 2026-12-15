import { brl } from "@/lib/format";

/** The server's minimum as a label: "R$ <n>" for whole reais, "R$ <n>,<cc>" otherwise.
 * "R$" and the number are joined by a no-break space (U+00A0), so a line never ends in a
 * lone "R$" (lote 167, QA nota 1). brl() turns that space into a plain one, so the cents
 * branch puts it back; brl() stays as it is in the rest of the site. */
export function freeShippingMinLabel(minBRL: number): string {
  return Number.isInteger(minBRL)
    ? `R$\u00a0${minBRL}`
    : brl(Math.round(minBRL * 100)).replace("R$ ", "R$\u00a0");
}

/** Which option the checkout makes free: always the cheapest one the CEP gets
 * (applyFreeShipping in the server, lote 156; Jairo, 12/12/2026). Goes after
 * "frete grátis ...". No carrier by name: the cheapest one changes with the CEP and the cart. */
export const FREE_OPTION = "na opção mais barata";

/** Whether products worth `pixCents` (Pix price) ship free: from the server's minimum up,
 * with no ceiling (lote 163, Jairo 12/12/2026: "Sim, tirar o teto"). */
export function shipsFree(minBRL: number, pixCents: number): boolean {
  return minBRL > 0 && pixCents >= Math.round(minBRL * 100);
}

/** "a partir de <minimum>": the products total (Pix price) that ships free. */
export function freeShippingRange(minBRL: number): string {
  return `a partir de ${freeShippingMinLabel(minBRL)}`;
}

/** The top bar's line. The bar is short: at 1280px a longer text pushes the buyer's name
 * out of the screen. */
export function freeShippingBarNote(minBRL: number): string {
  return `FRETE GRATIS A PARTIR DE ${freeShippingMinLabel(minBRL)} (VALOR NO PIX)`;
}

/**
 * The one free shipping rule, whole (CEO, G547, lote 167): "Frete grátis na opção mais barata em
 * compras a partir de R$ 300 (valor no Pix)." With the period. Every place that states the rule
 * uses it: product Entrega box, FAQs, /frete, cart fine print, llms and the Google data. The
 * value always comes from the server's minimum. Nothing about boosters (G548).
 */
export function freeShippingRule(minBRL: number): string {
  return `Frete grátis ${FREE_OPTION} em compras ${freeShippingRange(minBRL)} (valor no Pix).`;
}

/**
 * Where the whole rule does not fit (home seal, line under the price): "Frete grátis a partir de
 * R$ 300 (valor no Pix)" (CEO, 13/12: "no Pix" alone reads as if card buyers got no free shipping). "na opção mais barata" stays on /frete, where the seal and the line lead.
 * To change the short text, change only FREE_SHIPPING_SHORT_TAIL (the CEO diff marks it).
 */
export const FREE_SHIPPING_SHORT_TAIL = "(valor no Pix)";
export function freeShippingShort(minBRL: number): string {
  return `Frete grátis ${freeShippingRange(minBRL)} ${FREE_SHIPPING_SHORT_TAIL}`;
}

/** The home hero seal (lote 164, G526): the short text. Null without a minimum, and then the
 * hero keeps its "PLAYER 1 · READY" sticker. */
export function freeShippingBanner(minBRL: number): string | null {
  return minBRL > 0 ? freeShippingShort(minBRL) : null;
}

/** The line under the price of a product page (lote 164): the short text, at any price (no
 * ceiling since #226). Null only without a minimum. */
export function productFreeShippingLine(minBRL: number): string | null {
  return freeShippingBanner(minBRL);
}

/**
 * What the cart says about the free shipping, before any CEP:
 *   off       the server has no free shipping
 *   free      from the minimum up, with no ceiling
 *   missing   below the minimum
 */
export function cartFreeShipping(minBRL: number, pixCents: number): "off" | "free" | "missing" {
  if (minBRL <= 0) {
    return "off";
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

/** "Leve <qty> boosters e o frete é grátis" */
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
 *   free      enough units: the cheapest option is free, at any total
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

/** Lote 162 (G520): "Leve <qty> e o frete é grátis", the short line next to the price. */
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
 *   pick   the single unit: "Leve <qty>" with QUERO <qty>, which puts the deal's quantity in the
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
 *   null   not a line of the deal's booster, or the reais rule already makes it free, or the stock cannot reach the deal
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
  if (reais === "free") {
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

/**
 * The short line on top of the cart's fixed bar on the phone (G529, lote 166), so the push to
 * the minimum shows without scrolling (the summary box sits under the bar at 390x844). The
 * same count as the summary box (FreeShippingProgress in CartView), at any value: no ceiling.
 * Only reais, never a number of boosters, even if the booster rule is switched back on (CEO,
 * G548: no freight text names a booster count).
 *   null      no line: the server has no free shipping, or the summary shows the envelope note
 *   free      "✓ Frete grátis liberado"
 *   missing   "Faltam <amount> para o frete grátis", e.g. "Faltam R$ 132,30"
 * `envelope`: the summary trades "Faltam R$ N" for the envelope note (showsEnvelopeNote).
 */
export function cartBarFreeShipping(
  minBRL: number,
  pixCents: number,
  envelope: boolean,
): { kind: "free" } | { kind: "missing"; amount: string } | null {
  const state = cartFreeShipping(minBRL, pixCents);
  if (state === "off") {
    return null;
  }
  if (state === "free") {
    return { kind: "free" };
  }
  if (envelope) {
    return null;
  }
  return { kind: "missing", amount: brl(Math.round(minBRL * 100) - pixCents) };
}

/**
 * Lote 167 (G532): the line under "ESCOLHA COMO RECEBER" in the checkout's Entrega step, when
 * the Pix total is below the minimum: "Faltam R$ 0,01 no Pix para o frete grátis." The same
 * count as the cart's bar line (cartBarFreeShipping), so both say the same; null when the cart
 * earns it, the server has no minimum, or the cart shows the envelope note instead. Only reais,
 * never boosters (G548), as the cart's bar line.
 */
export function checkoutMissingFreeShipping(minBRL: number, pixCents: number, envelope: boolean): { amount: string } | null {
  const line = cartBarFreeShipping(minBRL, pixCents, envelope);
  if (!line || line.kind === "free") {
    return null;
  }
  return { amount: line.amount };
}

/** Lote 167 (G533): the card option's extra line, when the card total reaches the minimum but
 * the Pix total does not: the rule counts the Pix price, and the card pays the shipping. */
export const CARD_COUNTS_PIX = "O frete grátis conta o preço no Pix.";

export function cardMissesFreeShipping(
  minBRL: number,
  pixCents: number,
  cardCents: number,
  booster: ReturnType<typeof cartBoosterState>,
): boolean {
  return booster.state !== "free" && !shipsFree(minBRL, pixCents) && shipsFree(minBRL, cardCents);
}

/** Lote 176 (G567, R2 do Designer): "frete grátis liberado", the same words as the cart. */
export const FREE_SHIPPING_UNLOCKED = "frete grátis liberado";

/**
 * The phone bar's note in the checkout while no shipping is chosen yet, when the Pix total of
 * the products already reaches the minimum: "no Pix · frete grátis liberado". The label stays
 * "SEM O FRETE" (the total has no shipping yet). Null otherwise: card payment, a shipping
 * already chosen (then checkoutBarNote says "no Pix · frete grátis"), the server has no
 * minimum, or the cart is below it (then the note says nothing about free shipping). Only reais,
 * never a number of boosters (G548).
 */
export function checkoutBarUnlockedNote(
  payment: "pix" | "card",
  chosen: boolean,
  minBRL: number,
  pixCents: number,
): string | null {
  if (payment !== "pix" || chosen || cartFreeShipping(minBRL, pixCents) !== "free") {
    return null;
  }
  return `no Pix · ${FREE_SHIPPING_UNLOCKED}`;
}
