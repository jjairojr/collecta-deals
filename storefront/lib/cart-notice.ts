import { MAX_LINE_QTY, lineCap } from "@/lib/cart-add";
import { brl } from "@/lib/format";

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
 * Lote 158 (G508): debaixo do total da linha do carrinho, a conta que já existe,
 * "4 × R$ 174,90". Com 1 unidade não há linha. Não muda valor.
 */
export function eachText(qty: number, cents: number): string | null {
  return qty > 1 ? `${qty} × ${brl(cents)}` : null;
}

/** Lote 158 (G507): na página da carta, embaixo dos botões, só com algo no carrinho. */
export function alreadyInCartText(qty: number): string {
  return `Já no carrinho: ${qty}.`;
}

/** O ADICIONAR desligado da página da carta quando o carrinho já tem todo o estoque. */
export const ALL_IN_CART = "TODAS NO CARRINHO";

/** Quantas ainda cabem no carrinho: o estoque (até o teto por compra) menos o que já está lá. */
export function roomLeft(stock: number, inCart: number): number {
  return Math.max(0, lineCap(stock) - inCart);
}

/** A linha de cima do aviso quando o toque pôs só parte do que foi pedido: "ENTROU 1 DE 4". */
export function enteredOfText(entered: number, asked: number): string {
  return `ENTROU ${entered} DE ${asked}`;
}

/** Entrou alguma coisa, mas menos do que o pedido. */
export function enteredPart(entered: number, asked?: number): asked is number {
  return asked !== undefined && entered > 0 && entered < asked;
}
