/** Do mais barato ao mais caro, pelo preço no Pix; empate fica na ordem que veio. */
export function byLowestPrice<T extends { price: number }>(list: T[]): T[] {
  return [...list].sort((a, b) => a.price - b.price);
}

type Ranked = { price: number; featured?: boolean; promo?: string; wasPrice?: number; soldOut?: boolean; qty?: number };

// 0 destaque, 1 em promoção, 2 o resto, 3 esgotado.
function relevanceRank(p: Ranked): number {
  if (p.soldOut || (p.qty !== undefined && p.qty <= 0)) {
    return 3;
  }
  if (p.featured) {
    return 0;
  }
  if (p.promo || (p.wasPrice !== undefined && p.wasPrice > p.price)) {
    return 1;
  }
  return 2;
}

/**
 * "Mais relevantes" dos selados (lote 271, G519): destaque primeiro, depois em
 * promoção, depois o resto; esgotado sempre por último. Empate fica na ordem do
 * cadastro. Só muda a ordem: preço, estoque e promoção vêm como estão.
 */
export function byRelevance<T extends Ranked>(list: T[]): T[] {
  return list
    .map((item, i) => ({ item, i, rank: relevanceRank(item) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((x) => x.item);
}
