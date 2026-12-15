import { GAME_NAMES } from "@/lib/games";
import { setName } from "@/lib/sets";
import type { Single } from "@/lib/types";

// Lote 181: quando a busca é o nome de uma coleção ("reinado delta"), o resultado leva à
// página dela, que tem filtro e ordem por número.

/** Com mais coleções que isso batendo, nenhum botão aparece. */
export const MAX_SEARCH_COLLECTIONS = 2;

function words(s: string): string[] {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

export interface SearchCollection {
  game: string;
  code: string;
  /** Cartas daquela coleção no resultado. */
  count: number;
}

/**
 * As coleções cujo nome (em português ou em inglês) ou sigla tem todas as palavras da busca,
 * na ordem do resultado. Vazio quando nada bate ou quando batem mais de 2.
 */
export function searchedCollections(term: string, singles: Pick<Single, "game" | "set">[]): SearchCollection[] {
  const asked = words(term);
  if (asked.length === 0) {
    return [];
  }
  const found = new Map<string, SearchCollection>();
  for (const s of singles) {
    if (!s.set) {
      continue;
    }
    const key = `${s.game}\u0000${s.set}`;
    const hit = found.get(key);
    if (hit) {
      hit.count++;
      continue;
    }
    const known = new Set(words(`${setName(s.game, s.set) ?? ""} ${s.set}`));
    // "pokemon" ou "one piece" sozinhos são o jogo, não a coleção "Pokémon GO".
    const game = new Set(words(`${GAME_NAMES[s.game] ?? ""} ${s.game}`));
    if (asked.every((w) => known.has(w)) && !asked.every((w) => game.has(w))) {
      found.set(key, { game: s.game, code: s.set, count: 1 });
    }
  }
  const list = [...found.values()];
  return list.length > MAX_SEARCH_COLLECTIONS ? [] : list;
}
