import { priceCap } from "@/lib/gift-search";
import { isGiftSearch, searchCatalog, type SearchCatalog, type SearchResult } from "@/lib/search";
import { onlyGameWords } from "@/lib/search-terms";

// Design 21/12: saem "presente", "presentes" e as palavras de ligação ("de", "para", "pra").
// O resto é o nome que a pessoa procura. "kit de natal" e "ideia de presente" continuam no
// guia, como hoje.
const FILLER = /^(de|do|da|dos|das|para|pra|pro|o|a|os|as|um|uma|kit|kits|ideia|ideias)$/;

const plain = (w: string) => w.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * G937 (E361): "presente pikachu" sem resultado. Sem a palavra de presente, o resto acha
 * produtos em estoque: a tela mostra a busca do nome, com o título "{Nome} para presente".
 * Só o jogo ("presente pokemon"), o preço ("presente ate 100"), nada além da ocasião
 * ("presente") ou nome sem estoque ("presente jigglypuff") continuam como hoje.
 */
export function giftProducts(
  catalog: SearchCatalog,
  term: string,
): { term: string; title: string; result: SearchResult; pokemon: boolean } | undefined {
  if (!isGiftSearch(term) || priceCap(term) !== undefined) {
    return undefined;
  }
  const rest = term
    .split(/\s+/)
    .filter((w) => w && !isGiftSearch(w) && !FILLER.test(plain(w)))
    .join(" ");
  if (!rest || onlyGameWords(rest)) {
    return undefined;
  }
  const found = searchCatalog(catalog, rest);
  if (found.total === 0) {
    return undefined;
  }
  // O título já diz o nome corrigido ("presente xarizard" → "Charizard para presente").
  const name = found.missingNumber?.shown ?? found.corrected ?? rest;
  const result = { ...found, corrected: undefined };
  const pokemon = [...result.sealed, ...result.singles].some((p) => p.game === "pokemon");
  return { term: found.corrected ?? rest, title: `${name.charAt(0).toUpperCase()}${name.slice(1)} para presente`, result, pokemon };
}
