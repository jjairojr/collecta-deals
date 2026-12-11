import type { CartLine } from "@/lib/types";

// A linha é o item do estoque (sku), como o servidor confere o pedido
// (internal/api/orders.go, resolveLines). O texto da carta não entra: quando a
// loja corrige a coleção, a mesma carta virava duas linhas e travava o checkout.
export function lineKey(l: Pick<CartLine, "sku">): string {
  return l.sku;
}

/**
 * Unidades por linha que o servidor aceita (internal/api/orders.go, maxLineQty).
 * Acima disso a cotação do frete e o pedido são recusados, então o carrinho para aqui.
 */
export const MAX_LINE_QTY = 99;

/** O máximo que uma linha aceita: o estoque, até o teto do servidor. */
export function lineCap(stock?: number): number {
  return Math.min(stock ?? MAX_LINE_QTY, MAX_LINE_QTY);
}

/** The cart after adding qty of a line, capped by its stock and by MAX_LINE_QTY. */
export function addLine(lines: CartLine[], line: Omit<CartLine, "qty">, qty = 1): CartLine[] {
  const key = lineKey(line);
  const cap = lineCap(line.stock);
  if (lines.some((l) => lineKey(l) === key)) {
    return lines.map((l) =>
      lineKey(l) === key ? { ...line, qty: Math.min(l.qty + qty, cap) } : l,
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

const KINDS = ["single", "sealed", "accessory"];

function isSavedLine(l: unknown): l is CartLine {
  if (typeof l !== "object" || l === null) {
    return false;
  }
  const line = l as Record<string, unknown>;
  const text = (v: unknown) => typeof v === "string" && v !== "";
  const whole = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;
  const optional = (v: unknown, ok: (v: unknown) => boolean) => v === undefined || ok(v);
  return (
    text(line.sku) &&
    text(line.name) &&
    typeof line.slug === "string" &&
    typeof line.meta === "string" &&
    typeof line.seller === "string" &&
    KINDS.includes(line.kind as string) &&
    whole(line.price) &&
    whole(line.qty) &&
    line.qty !== 0 &&
    optional(line.stock, whole) &&
    optional(line.cardPrice, whole) &&
    optional(line.shipsFrom, (v) => typeof v === "string") &&
    optional(line.imageURL, (v) => typeof v === "string")
  );
}

/**
 * O carrinho guardado no navegador. Linha quebrada fica de fora, sem derrubar a
 * página, e o mesmo item em duas linhas vira uma, com os dados da mais nova.
 */
export function savedCart(raw: string | null): CartLine[] {
  let saved: unknown;
  try {
    saved = JSON.parse(raw ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(saved)) {
    return [];
  }
  return saved
    .filter(isSavedLine)
    .reduce<CartLine[]>((lines, { qty, ...line }) => addLine(lines, line, qty), [])
    .filter((l) => l.qty > 0);
}
