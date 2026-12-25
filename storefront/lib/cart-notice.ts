import { MAX_LINE_QTY, lineKey } from "@/lib/cart-add";
import { isGradedCondition } from "@/lib/grade";
import type { CartLine } from "@/lib/types";

/** "NO CARRINHO: 2", com tudo o que há daquele produto no carrinho. */
export function inCartText(qty: number): string {
  return `NO CARRINHO: ${qty}`;
}

/** Por que o toque não pôs nada: acabou o estoque, ou a linha chegou ao teto por compra. */
export function capText(stock?: number): string {
  if (stock === undefined || stock > MAX_LINE_QTY) {
    return `O limite é ${MAX_LINE_QTY} por compra, e já estão no carrinho.`;
  }
  return `Só temos ${stock}, e já ${stock === 1 ? "está" : "estão"} no carrinho.`;
}

/**
 * G175: o acessório que o aviso oferece depois de pôr uma carta, ou nada. A slab ("PSA 10" no
 * meta da linha, como a página e a lista gravam) já vem lacrada, e o toploader não cabe nela.
 */
export function toastOffer<A extends { sku: string }>(
  accessory: A | undefined,
  lastAdded: { key: string; sku: string; kind: CartLine["kind"] } | null,
  lines: Pick<CartLine, "sku" | "meta">[],
): A | undefined {
  if (!accessory || lastAdded?.kind !== "single" || lastAdded.sku === accessory.sku) {
    return undefined;
  }
  const added = lines.find((l) => lineKey(l) === lastAdded.key);
  if (added?.meta.split(" · ").some(isGradedCondition)) {
    return undefined;
  }
  return lines.some((l) => l.sku === accessory.sku) ? undefined : accessory;
}
