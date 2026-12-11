// The Natal bar at the top promises a delivery date ("Peça até 09/12 para chegar até
// 24/12") that a pre-order shipping until 15/12 contradicts. It is only hidden where
// the two would show together; the Vitrine screen and every other page keep it.

/** Products the bar must not show next to while in pre-order, and the list pages that lead to them. */
const CONFLICTS: Record<string, string[]> = {
  "pokemon-gem-pack-vol-07": ["/selado/pokemon/chines"],
};

const PROMISE = /pe[çc]a até|chegar até/i;

/** The bar promises a delivery date: its image (by the alt text) or, without one, its phrases. */
export function barPromisesDelivery(bar: { imageAlt?: string; phrases: string[] }): boolean {
  return bar.imageAlt !== undefined ? PROMISE.test(bar.imageAlt) : bar.phrases.some((p) => PROMISE.test(p));
}

/** Slugs the bar must not show next to today; empty when it promises no date or they are in stock. */
export function barConflicts(
  products: { slug: string; shipsFrom?: string }[],
  bar: { imageAlt?: string; phrases: string[] },
): string[] {
  if (!barPromisesDelivery(bar)) {
    return [];
  }
  return products.filter((p) => p.shipsFrom && p.slug in CONFLICTS).map((p) => p.slug);
}

/** True on the page of one of those products and its lists, and in the cart and the checkout with one of them. */
export function hidesBar(pathname: string, cart: { slug: string }[], slugs: string[]): boolean {
  if (slugs.some((s) => pathname === `/selado/${s}` || CONFLICTS[s]?.includes(pathname))) {
    return true;
  }
  return (pathname === "/carrinho" || pathname === "/checkout") && cart.some((l) => slugs.includes(l.slug));
}

/** Where the cart is kept in the browser (lib/cart-storage.ts). */
export const CART_KEY = "collecta.cart.v2";
export const HIDDEN_ATTR = "data-sem-faixa";

/**
 * The cart is only read after the page is on screen, so opening the cart or the
 * checkout directly showed the bar and took it away (a 62 px jump). This runs before
 * the bar is painted and hides it by CSS; DeadlineBar then takes over.
 */
export function barBootScript(slugs: string[]): string {
  return `(function(d){try{var p=location.pathname;if(p!=="/carrinho"&&p!=="/checkout")return;var s=${JSON.stringify(slugs)},l=JSON.parse(localStorage.getItem(${JSON.stringify(CART_KEY)})||"[]");if(l.some(function(x){return s.indexOf(x.slug)>=0}))d.documentElement.setAttribute(${JSON.stringify(HIDDEN_ATTR)},"")}catch(e){}})(document);`;
}
