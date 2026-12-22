import { christmasPickupOpen } from "@/lib/christmas";

/**
 * Lote 274 (E320, E316, E319): até 24/12 a home e o /pokemon-tcg dizem que o presente de Natal sai
 * pela retirada na loja, com link para o guia de presente. Nenhuma data de entrega por envio (P1 do
 * CEO): por transportadora nada chega antes do Natal. De 24/12 às 20h em diante a linha some (G918).
 */
/** Lote 275 (Lead, seq. 9146): com "em Goiânia", como a frase da retirada do #367 e do #373. */
export const GIFT_PICKUP_LINE = "Presente de Natal: retire na loja em Goiânia até 24/12 às 20h";

/** O guia para onde a linha leva. */
export const GIFT_GUIDE_SLUG = "presente-pokemon";

/**
 * Se a linha aparece, pela hora de Brasília. G918: até 24/12 às 20h (christmasPickupOpen), quando
 * a retirada fecha. Página ISR confere de novo no navegador (GiftPickupLine). Aceita só a data.
 */
export function showGiftPickup(moment?: string): boolean {
  return christmasPickupOpen(moment);
}
