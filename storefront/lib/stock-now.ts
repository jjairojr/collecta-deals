import { heldSKUs } from "@/lib/cart-order";
import type { CartPrice } from "@/lib/types";

export interface CartNow {
  stock: Record<string, number>;
  /** G1230: o preço de hoje de cada item, em centavos. Vazio na rota de antes. */
  prices: Record<string, CartPrice>;
}

/**
 * Quanto há agora de cada item e o preço de hoje, pelo /api/carrinho/estoque. `null`
 * se não deu para saber o estoque.
 */
export async function fetchCartNow(
  lines: { sku: string; qty: number }[],
  signal?: AbortSignal,
): Promise<CartNow | null> {
  try {
    const res = await fetch("/api/carrinho/estoque", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lines: lines.map(({ sku, qty }) => ({ sku, qty })) }),
      signal,
    });
    if (!res.ok) {
      return null;
    }
    const body = (await res.json()) as { stock?: Record<string, number>; prices?: Record<string, CartPrice> };
    if (!body.stock) {
      return null;
    }
    const prices = body.prices && typeof body.prices === "object" ? body.prices : {};
    return { stock: body.stock, prices };
  } catch {
    return null;
  }
}

/** Quanto há agora de cada item, pelo /api/carrinho/estoque. `null` se não deu para saber. */
export async function fetchStock(
  lines: { sku: string; qty: number }[],
  signal?: AbortSignal,
): Promise<Record<string, number> | null> {
  return (await fetchCartNow(lines, signal))?.stock ?? null;
}

/** Quanto a conferência do toque pode esperar antes de seguir como antes. */
export const TAP_CHECK_MS = 2500;

/**
 * Quanto há agora de um item, no toque de COMPRAR AGORA ou ADICIONAR (G389). A página
 * pode ter uns minutos, e a carta pode ter sido vendida nesse meio tempo. `null` quer
 * dizer que não deu para saber (falha, demora, item do pedido aberto do próprio
 * cliente): quem chamou segue como antes, e o pedido ainda confere no servidor.
 */
export async function stockNow(sku: string, qty = 1): Promise<number | null> {
  if (heldSKUs().includes(sku)) {
    return null;
  }
  const stock = await fetchStock([{ sku, qty }], AbortSignal.timeout(TAP_CHECK_MS));
  const left = stock?.[sku];
  return typeof left === "number" && Number.isInteger(left) && left >= 0 ? left : null;
}
