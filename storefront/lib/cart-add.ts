import type { CartLine } from "@/lib/types";

// A line is identified by product + seller + condition, so the same card from
// two sellers stays as two lines.
export function lineKey(l: Pick<CartLine, "slug" | "seller" | "meta">): string {
  return `${l.slug}|${l.seller}|${l.meta}`;
}

/** The cart after adding qty of a line, capped by its stock. */
export function addLine(lines: CartLine[], line: Omit<CartLine, "qty">, qty = 1): CartLine[] {
  const key = lineKey(line);
  const cap = line.stock ?? Infinity;
  if (lines.some((l) => lineKey(l) === key)) {
    return lines.map((l) =>
      lineKey(l) === key ? { ...l, stock: line.stock, qty: Math.min(l.qty + qty, cap) } : l,
    );
  }
  return [...lines, { ...line, qty: Math.min(qty, cap) }];
}

/**
 * How many units adding really puts in the cart: less than qty when the stock
 * cuts part of it, 0 at the cap. A kit counts as one unit of its line.
 */
export function addedUnits(lines: CartLine[], line: Omit<CartLine, "qty">, qty = 1): number {
  const units = (ls: CartLine[]) => ls.reduce((n, l) => n + l.qty, 0);
  return Math.max(0, units(addLine(lines, line, qty)) - units(lines));
}
