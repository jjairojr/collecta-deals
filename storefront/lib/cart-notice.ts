import { MAX_LINE_QTY } from "@/lib/cart-add";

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
