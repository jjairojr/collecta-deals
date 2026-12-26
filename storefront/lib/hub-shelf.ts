/** G948 V2: abaixo disso, o hub mostra também as cartas avulsas mais caras do jogo. */
export const HUB_SINGLES_BELOW = 6;
/** G948 V2: quantas cartas avulsas entram na seção. */
export const HUB_SINGLES_COUNT = 6;

/**
 * G948 V2: com menos de 6 selados, quem chega pela busca via só caixa cara. A seção "Cartas
 * avulsas {jogo} em estoque" mostra 6 cartas, do mais caro ao mais barato. Com 6 ou mais
 * selados, nada muda.
 */
export function hubSingles<T extends { price: number }>(cards: T[], sealedCount: number): T[] {
  if (sealedCount >= HUB_SINGLES_BELOW) {
    return [];
  }
  return [...cards].sort((a, b) => b.price - a.price).slice(0, HUB_SINGLES_COUNT);
}
