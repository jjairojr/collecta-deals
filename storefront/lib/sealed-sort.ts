/** Do mais barato ao mais caro, pelo preço no Pix; empate fica na ordem que veio. */
export function byLowestPrice<T extends { price: number }>(list: T[]): T[] {
  return [...list].sort((a, b) => a.price - b.price);
}
