import { FREE_OPTION, productFreeShippingLine, shipsFree } from "@/lib/free-shipping";

/**
 * G1120: a linha embaixo do preço da carta. Com o Pix da carta já no mínimo do servidor, ela diz
 * que esta carta sozinha tem frete grátis. Abaixo do mínimo, a frase de sempre. Sem mínimo, nada.
 * Conta em centavos (o Pix) contra o mínimo em reais, pela mesma regra do carrinho.
 */
export function singleFreeShippingLine(minBRL: number, pixCents: number): string | null {
  const line = productFreeShippingLine(minBRL);
  if (!line) return null;
  return shipsFree(minBRL, pixCents) ? `Frete grátis nesta carta, ${FREE_OPTION}` : line;
}
