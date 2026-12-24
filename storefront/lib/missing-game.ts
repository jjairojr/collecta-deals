import { searchCatalog, type SearchCatalog } from "@/lib/search";
import type { Accessory } from "@/lib/types";

// G1033 (Designer, design.md "G1033"): a busca de um jogo que a loja não tem. Em vez de
// "Confira a escrita", a tela diz que não tem e mostra o sleeve standard que serve.

/** O começo do título. Fica só aqui: a troca por "Por enquanto, não temos" é nesta linha. */
export const MISSING_GAME_TITLE = "Ainda não temos";

export interface MissingGame {
  /** O id do jogo no catálogo ("lorcana"). */
  id: string;
  /** O nome curto do título ("Lorcana", e não "Disney Lorcana"). */
  name: string;
  /** O sleeve standard da loja serve nas cartas dele. */
  sleeveFits: boolean;
  /** O termo é só sleeve e o jogo ("sleeve lorcana"): a tela mostra os sleeves standard. */
  sleeves?: boolean;
}

// Lorcana e Gundam o site já conhece (games.ts), e a busca decide o jogo. Yu-Gi-Oh! e Magic
// ficam só neste mapa de texto, sem virar jogo do site. As palavras vão da mais longa para a
// mais curta, para sair inteiras do termo ("sleeve disney lorcana").
const GAMES: (MissingGame & { words: string[] })[] = [
  { id: "lorcana", name: "Lorcana", sleeveFits: true, words: ["disney lorcana", "lorcana"] },
  { id: "gundam", name: "Gundam", sleeveFits: true, words: ["gundam card game", "gundam"] },
  // G1067: "mtg" é a sigla de Magic: The Gathering.
  { id: "magic", name: "Magic", sleeveFits: true, words: ["magic the gathering", "magic", "mtg"] },
  { id: "yugioh", name: "Yu-Gi-Oh!", sleeveFits: false, words: ["yu gi oh", "yugioh"] },
];

// Sem acento e com espaço nas pontas: " yu gi oh " acha a palavra inteira.
const spaced = (text: string) =>
  ` ${text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()} `;

const has = (term: string, word: string) => spaced(term).includes(` ${word} `);

// "sleeve lorcana", "sleeves para gundam": fora o nome do jogo, só sobra sleeve.
const SLEEVE = /^sleeves?$/;
const SLEEVE_TERM = /^(sleeves?|para|pra|de)$/;

/**
 * O jogo sem produto da busca. Vale o jogo que a busca decidiu (G1006) ou, sem jogo decidido,
 * o nome de Yu-Gi-Oh! ou Magic no termo. Com 1 item do jogo no catálogo, em estoque ou
 * esgotado, volta a busca de sempre.
 */
export function missingGame(catalog: SearchCatalog, term: string, game?: string): MissingGame | undefined {
  // G1073: o nome inteiro, de mais de uma palavra ("magic the gathering"), vale antes do jogo
  // que a busca decidiu por uma palavra solta ("gathering").
  const named = GAMES.find((g) => g.words.some((w) => w.includes(" ") && has(term, w)));
  const found =
    named ?? (game ? GAMES.find((g) => g.id === game) : GAMES.find((g) => g.words.some((w) => has(term, w))));
  if (!found) {
    return undefined;
  }
  const { soldOut } = catalog;
  const items = [catalog.singles, catalog.sealed, catalog.accessories, soldOut.singles, soldOut.sealed, soldOut.accessories];
  if (items.some((list) => list.some((p) => p.game === found.id))) {
    return undefined;
  }
  const left = found.words
    .reduce((rest, w) => rest.split(` ${w} `).join(" "), spaced(term))
    .split(" ")
    .filter(Boolean);
  const sleeves = left.some((w) => SLEEVE.test(w)) && left.every((w) => SLEEVE_TERM.test(w));
  // "sleeve yugioh" segue a busca de sempre: o standard não serve.
  if (sleeves && !found.sleeveFits) {
    return undefined;
  }
  const { id, name, sleeveFits } = found;
  return { id, name, sleeveFits, sleeves };
}

// O Accessory não tem campo de tamanho: o que não é standard sai pelo nome.
const NOT_STANDARD = /\b(japones|japanese|small|mini)\b/;

/** Os sleeves standard em estoque, na ordem da busca "sleeve". Nunca um esgotado. */
export function standardSleeves(catalog: SearchCatalog): Accessory[] {
  return searchCatalog(catalog, "sleeve", { exact: true }).accessories.filter((a) => !NOT_STANDARD.test(spaced(a.name)));
}
