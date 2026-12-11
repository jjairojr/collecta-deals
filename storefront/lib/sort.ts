export const SORTS = [
  { id: "relevancia", label: "Mais relevantes" },
  { id: "menor-preco", label: "Menor preço" },
  { id: "maior-preco", label: "Maior preço" },
  { id: "novidades", label: "Novidades" },
];

export function sortProducts<T extends { price: number; addedAt?: string }>(list: T[], sort: string): T[] {
  switch (sort) {
    case "menor-preco":
      return [...list].sort((a, b) => a.price - b.price);
    case "maior-preco":
      return [...list].sort((a, b) => b.price - a.price);
    case "novidades":
      return [...list].sort((a, b) => (b.addedAt ?? "").localeCompare(a.addedAt ?? ""));
    default:
      return list;
  }
}
