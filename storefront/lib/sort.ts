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
