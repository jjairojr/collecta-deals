// O idioma da carta como o comprador lê. O cadastro guarda "JP" dentro da versão
// ("Foil JP", "AR (JP)"), e só ele vale: nada se deduz do nome nem da coleção, e
// carta sem idioma no cadastro não ganha palavra nenhuma.
const JP = /\(JP\)|\bJP\b/;

export const JAPANESE = "Japonês";

/** Linha da página da carta Pokémon japonesa (G405, texto do Designer). Só Pokémon:
 * a regra de torneio dos outros jogos não foi confirmada. */
export const JAPANESE_TOURNAMENT_NOTE =
  "Para coleção. Não vale em torneio oficial no Brasil, onde se joga com cartas em português e inglês.";

// Lote 190 (G612): slab lacrado não vai para torneio em nenhuma língua, então a linha
// confunde. O selo "Japonês" da linha de cima segue no slab.
export function showsJapaneseNote(item: { game: string; variant?: string; grade?: string }): boolean {
  return item.game === "pokemon" && !item.grade && isJapanese(item.variant);
}

export function isJapanese(variant: string | undefined): boolean {
  return JP.test(variant ?? "");
}

/** Filtro IDIOMA das listas (G406). O cadastro só marca o japonês, então as outras
 * cartas ficam em "Outros", sem chutar inglês ou português. */
export const LANGUAGE_FILTER = [
  { value: "JP", label: JAPANESE },
  { value: "outros", label: "Outros" },
] as const;

export function languageKey(card: { variant?: string; language?: string }): "JP" | "outros" {
  return isJapanese(card.variant) || card.language === "JP" ? "JP" : "outros";
}

/** "Foil JP" → "Foil"; "JP" → "". Sem a marca, a versão volta igual. */
export function variantWithoutLanguage(variant: string | undefined): string {
  return isJapanese(variant) ? variant!.replace(JP, "").replace(/\s+/g, " ").trim() : (variant ?? "");
}

/** Se a abertura da lista avisa do idioma: um terço ou mais das cartas em japonês. */
export function manyJapanese(cards: { variant?: string }[]): boolean {
  return cards.length > 0 && cards.filter((c) => isJapanese(c.variant)).length * 3 >= cards.length;
}
