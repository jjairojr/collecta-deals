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

/** True when adding would leave more units in the cart, false at the stock cap. */
export function cartGrows(lines: CartLine[], line: Omit<CartLine, "qty">, qty = 1): boolean {
  const units = (ls: CartLine[]) => ls.reduce((n, l) => n + l.qty, 0);
  return units(addLine(lines, line, qty)) > units(lines);
}
