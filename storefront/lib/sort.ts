export const SORTS = [
  { id: "relevancia", label: "Mais relevantes" },
  { id: "menor-preco", label: "Menor preço" },
  { id: "maior-preco", label: "Maior preço" },
  { id: "novidades", label: "Novidades" },
];

export const NUMBER_SORT = "numero";

// Nas listas de cartas há também a ordem pelo número, que é a de quem monta coleção.
export const SINGLE_SORTS = [SORTS[0], { id: NUMBER_SORT, label: "Número" }, ...SORTS.slice(1)];

// "9/102" antes de "10/102", "108/103" antes de "116/103", os "TG05/TG30" juntos.
// Carta sem número fica no fim.
export function byCardNumber(a: { number?: string }, b: { number?: string }): number {
  if (!a.number || !b.number) {
    return (a.number ? 0 : 1) - (b.number ? 0 : 1);
  }
  return a.number.localeCompare(b.number, "pt-BR", { numeric: true, sensitivity: "base" });
}

// Os n primeiros com pelo menos 1 de cada jogo (lote 195, G630): pega o primeiro de cada
// jogo, completa com os seguintes da lista e devolve na ordem da lista. Quem já estava
// entre os n não muda de lugar; o jogo que faltava entra no lugar do último.
export function onePerGame<T extends { game: string }>(list: T[], n: number): T[] {
  const picked = new Set<number>();
  const games = new Set<string>();
  list.forEach((item, i) => {
    if (picked.size < n && !games.has(item.game)) {
      games.add(item.game);
      picked.add(i);
    }
  });
  list.forEach((_, i) => {
    if (picked.size < n) {
      picked.add(i);
    }
  });
  return list.filter((_, i) => picked.has(i));
}

// Destaque da loja primeiro (a mesma régua do desempate da busca, G617).
export const isFeatured = (item: object) => ("featured" in item && item.featured ? 1 : 0);

// /singles/pokemon, /singles/onepiece e /singles/riftbound. Ficam de fora /singles (os jogos
// juntos), as páginas de coleção e /graduadas.
export const isGameList = (basePath: string | null) => /^\/singles\/[^/]+$/.test(basePath ?? "");

// "Mais relevantes" na lista de cartas de um jogo, sem coleção escolhida (lote 195, G632):
// destaque, depois o maior preço. O catálogo não tem número de vendas (G635), então esse
// passo fica de fora. Preço igual mantém a ordem do catálogo, e a página 2 continua a mesma
// fila. Com coleção escolhida, em outra ordem, em /singles e em /graduadas, nada muda.
export function sortSingles<T extends { price: number; addedAt?: string; number?: string }>(
  list: T[],
  sort: string,
  wholeGame: boolean,
): T[] {
  if (sort === "relevancia" && wholeGame) {
    return [...list].sort((a, b) => isFeatured(b) - isFeatured(a) || b.price - a.price);
  }
  return sortProducts(list, sort);
}

export function sortProducts<T extends { price: number; addedAt?: string; number?: string }>(list: T[], sort: string): T[] {
  switch (sort) {
    case "menor-preco":
      return [...list].sort((a, b) => a.price - b.price);
    case "maior-preco":
      return [...list].sort((a, b) => b.price - a.price);
    case "novidades":
      return [...list].sort((a, b) => (b.addedAt ?? "").localeCompare(a.addedAt ?? ""));
    case NUMBER_SORT:
      return [...list].sort(byCardNumber);
    default:
      return list;
  }
}
