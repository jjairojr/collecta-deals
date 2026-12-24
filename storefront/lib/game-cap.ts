import { priceCap, withoutPrice } from "@/lib/gift-search";
import { searchCatalog, type Product, type SearchCatalog, type SearchKind, type SearchResult } from "@/lib/search";
import { GAME_NAMES } from "@/lib/games";
import { gameOf } from "@/lib/search-terms";

/**
 * #435, "{jogo} ate N" (regra final, Lead 12223 e Designer 22/12, review/design.md). O teto vale
 * para selado, carta avulsa e acessório do jogo; a lista é a busca do termo sem o preço. Produto
 * de outro jogo nunca entra; acessório sem jogo (sleeve, fichário) entra se a busca o achar.
 * - Cabe algo: só o que cabe, do mais caro para o mais barato, com o título "Em estoque até R$ N".
 * - Nada cabe: tudo do jogo, do menor preço para o maior, com o aviso no lugar do "Não achamos".
 * - Jogo sem nada em estoque (ou termo sem jogo, ou sem preço): undefined, fica o "Não achamos".
 * Preço igual fica na ordem da busca: a mesma em toda rodada.
 */
export interface GameCap {
  cap: number;
  game: string;
  fits: boolean;
  result: SearchResult;
}

const KINDS: { kind: SearchKind; key: "sealed" | "singles" | "accessories" }[] = [
  { kind: "sealed", key: "sealed" },
  { kind: "single", key: "singles" },
  { kind: "accessory", key: "accessories" },
];

export function gameCap(catalog: SearchCatalog, term: string): GameCap | undefined {
  const cap = priceCap(term);
  const game = gameOf(term);
  const rest = withoutPrice(term);
  if (cap === undefined || !game || !rest) {
    return undefined;
  }
  const found = searchCatalog(catalog, rest);
  const ofGame = <T extends Product>(list: T[]) => list.filter((p) => p.game === game || !(p.game in GAME_NAMES));
  const lists = { sealed: ofGame(found.sealed), singles: ofGame(found.singles), accessories: ofGame(found.accessories) };
  const all: Product[] = [...lists.sealed, ...lists.singles, ...lists.accessories];
  // Jogo sem nada em estoque: fica o "Não achamos", mesmo com acessório sem jogo.
  if (!all.some((p) => p.game === game)) {
    return undefined;
  }
  const cents = Math.round(cap * 100);
  const fits = all.some((p) => p.price <= cents);
  // Cabe algo: do mais caro para o mais barato. Nada cabe: do menor preço para o maior.
  const way = fits ? -1 : 1;
  const pick = <T extends Product>(list: T[]) =>
    list.filter((p) => !fits || p.price <= cents).sort((a, b) => way * (a.price - b.price));
  const sealed = pick(lists.sealed);
  const singles = pick(lists.singles);
  const accessories = pick(lists.accessories);
  const firstOf = { sealed: sealed[0], singles: singles[0], accessories: accessories[0] };
  // Em "Tudo", abre o tipo com o 1º produto da ordem.
  const order = KINDS.filter((k) => firstOf[k.key])
    .sort((a, b) => way * (firstOf[a.key].price - firstOf[b.key].price))
    .map((k) => k.kind);
  return {
    cap,
    game,
    fits,
    result: {
      sealed,
      singles,
      accessories,
      total: sealed.length + singles.length + accessories.length,
      order,
      soldOut: [],
      parts: [],
    },
  };
}
