// O idioma da carta como o comprador lê. O cadastro guarda "JP" dentro da versão
// ("Foil JP", "AR (JP)"), e só ele vale: nada se deduz do nome nem da coleção, e
// carta sem idioma no cadastro não ganha palavra nenhuma.
const JP = /\(JP\)|\bJP\b/;

export const JAPANESE = "Japonês";

export function isJapanese(variant: string | undefined): boolean {
  return JP.test(variant ?? "");
}

/** "Foil JP" → "Foil"; "JP" → "". Sem a marca, a versão volta igual. */
export function variantWithoutLanguage(variant: string | undefined): string {
  return isJapanese(variant) ? variant!.replace(JP, "").replace(/\s+/g, " ").trim() : (variant ?? "");
}

/** Se a abertura da lista avisa do idioma: um terço ou mais das cartas em japonês. */
export function manyJapanese(cards: { variant?: string }[]): boolean {
  return cards.length > 0 && cards.filter((c) => isJapanese(c.variant)).length * 3 >= cards.length;
}
