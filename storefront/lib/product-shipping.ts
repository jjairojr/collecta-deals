// Lote 249 (PR 1): "Ver frete e prazo" na página do selado. A cotação é a do checkout
// (quoteShipping com orderLines e "pix", que é como o checkout abre), só do produto escolhido.

import { lineKey } from "@/lib/cart-add";
import {
  carriersOf,
  cheapestFirst,
  isPickup,
  orderLines,
  quoteSummary,
  type OrderLineInput,
  type ShippingOption,
} from "@/lib/checkout";
import type { CartLine } from "@/lib/types";

/** Quanto a página espera a pessoa parar de tocar no "+" antes de cotar. */
export const QUOTE_WAIT_MS = 400;

/** "FRETE PARA 1 UNIDADE", "FRETE PARA 3 UNIDADES", "FRETE PARA 1 KIT", "FRETE PARA 2 KITS". */
export function quoteTitle(qty: number, kit: boolean): string {
  const one = qty === 1;
  const word = kit ? (one ? "KIT" : "KITS") : one ? "UNIDADE" : "UNIDADES";
  return `FRETE PARA ${qty} ${word}`;
}

/** As linhas que o checkout mandaria só com esta escolha no carrinho. */
export function productQuoteLines(line: Omit<CartLine, "qty">, qty: number): OrderLineInput[] {
  return orderLines([{ ...line, qty }]);
}

/** Qual cotação a tela mostra: muda com o CEP, o produto ou o kit e a quantidade. */
export function productQuoteKey(cep: string, line: Pick<CartLine, "sku">, qty: number): string {
  return `${cep}|${line.sku}|${qty}`;
}

/**
 * O checkout vai cotar outra coisa: há outro item no carrinho, ou este mesmo em quantidade
 * maior (COMPRAR AGORA fica com a maior). Aí a página avisa que o frete é só deste produto.
 */
export function cartQuotesOther(cart: CartLine[], line: Pick<CartLine, "sku">, qty: number): boolean {
  const key = lineKey(line);
  return cart.some((l) => lineKey(l) !== key || l.qty > qty);
}

export interface ProductQuote {
  carriers: ShippingOption[];
  pickup: ShippingOption | null;
}

/** As opções na ordem do checkout: transportadoras da mais barata à mais cara, retirada por último. "Juntar" não entra. */
export function productQuote(services: ShippingOption[]): ProductQuote {
  return {
    carriers: cheapestFirst(carriersOf(services)),
    pickup: services.find((s) => isPickup(s.serviceID)) ?? null,
  };
}

/** O que vai no evento product_shipping_quote: o resultado e o resumo, nunca o CEP. */
export function productQuoteEvent(
  status: "ok" | "empty" | "error",
  carriers: ShippingOption[],
): { status: "ok" | "empty" | "error"; options: number; cheapestBRL: number; free: boolean } {
  return { status, ...quoteSummary(status === "ok" ? carriers : []) };
}
