import { pickupBeforeChristmas } from "@/lib/christmas";
import { storeNow } from "@/lib/preorder";

/**
 * Lote 274 (E320, E316, E319): até 24/12 a home e o /pokemon-tcg dizem que o presente de Natal sai
 * pela retirada na loja, com link para o guia de presente. Nenhuma data de entrega por envio (P1 do
 * CEO): por transportadora nada chega antes do Natal. G953: a linha some às 20h de 24/12, quando a
 * loja fecha (pickupBeforeChristmas).
 */

/** Lote 275 (Lead, seq. 9146): com "em Goiânia", como a frase da retirada do #367 e do #373. */
export const GIFT_PICKUP_LINE = "Presente de Natal: retire na loja em Goiânia até 24/12 às 20h";

/**
 * O guia de presente: o endereço que a home, o /selado, o /pokemon-tcg, a busca de presente e o
 * próprio guia leem. G1246: "presente-pokemon-ate-100". O antigo, "presente-pokemon", leva a
 * este com 308 (next.config.mjs, que não lê TypeScript e repete o endereço).
 */
export const GIFT_GUIDE_SLUG = "presente-pokemon-ate-100";

/**
 * Se a linha aparece, pela hora de Brasília (G953: até 24/12 às 19h59). Uma data sozinha conta
 * como o começo do dia. Página ISR confere de novo no navegador (GiftPickupLine).
 */
export function showGiftPickup(now: string = storeNow()): boolean {
  return pickupBeforeChristmas(now);
}
