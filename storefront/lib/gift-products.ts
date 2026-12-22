import { priceCap } from "@/lib/gift-search";
import { isGiftSearch, searchCatalog, type SearchCatalog, type SearchResult } from "@/lib/search";
import { onlyGameWords } from "@/lib/search-terms";

// Palavras que sobram de "presente de natal para o filho": não dizem o produto.
const FILLER = /^(de|do|da|dos|das|para|pra|pro|o|a|os|as|um|uma|kit|kits|ideia|ideias|filho|filha|namorad[oa]|crianca|criancas|menino|menina|amigo|amiga)$/;

const plain = (w: string) => w.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * G937 (E361): "presente pikachu" sem resultado. Sem a palavra de presente, o resto acha
 * produtos em estoque: a tela mostra esses produtos com o guia de presentes junto.
 * Só o jogo ("presente pokemon"), o preço ("presente ate 100") ou nada além da ocasião
 * ("kit de natal") continuam no guia, como hoje.
 */
export function giftProducts(catalog: SearchCatalog, term: string): { term: string; result: SearchResult } | undefined {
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
  const result = searchCatalog(catalog, rest);
  return result.total > 0 ? { term: result.corrected ?? rest, result } : undefined;
}
