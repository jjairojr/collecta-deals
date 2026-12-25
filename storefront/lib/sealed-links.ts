import type { Sealed } from "@/lib/types";

// G553: o booster 30 Anos JP tinha poucos links vindos de dentro do site, e com o
// texto "VER". As páginas vizinhas dele (as coleções de cartas avulsas 30th
// Celebration, as cartas delas e as prateleiras de booster box, combo e blister)
// passam a apontar para ele com o nome do produto. O link só aparece com o
// produto na loja; o nome vem do catálogo, então acompanha a página dele.
interface SealedLink {
  sealed: string;
  game: string;
  /** Coleções de cartas avulsas (o código da coleção, como no catálogo). */
  singlesSets: string[];
  /** Prateleiras de selado (/selado/<jogo>/<prateleira>). */
  shelves: string[];
}

const LINKS: SealedLink[] = [
  {
    sealed: "pokemon-30th-booster-jp",
    game: "pokemon",
    singlesSets: ["30th Celebration (Japanese)", "30C"],
    shelves: ["booster-box", "combo-de-pacotes", "blister"],
  },
  // G1018 R6: a coleção de cartas OP18 e as cartas dela citam a caixa e o case. Sem
  // prateleira nova; o código "OP18" é o das cartas no catálogo e em lib/sets.
  {
    sealed: "onepiece-booster-box-one-piece-op18-the-dominance-of-god",
    game: "onepiece",
    singlesSets: ["OP18"],
    shelves: [],
  },
  {
    sealed: "onepiece-case-op18",
    game: "onepiece",
    singlesSets: ["OP18"],
    shelves: [],
  },
];

function pick(sealed: Pick<Sealed, "slug">[], match: (l: SealedLink) => boolean) {
  const slugs = new Set(LINKS.filter(match).map((l) => l.sealed));
  return sealed.filter((s) => slugs.has(s.slug));
}

/** Os selados para citar na coleção de cartas avulsas e nas cartas dela. */
export function sealedForSet<T extends Pick<Sealed, "slug">>(game: string, set: string, sealed: T[]): T[] {
  return pick(sealed, (l) => l.game === game && l.singlesSets.includes(set)) as T[];
}

/** Os selados para citar numa prateleira, menos os que já estão nela. */
export function sealedForShelf<T extends Pick<Sealed, "slug">>(
  game: string,
  shelf: string,
  sealed: T[],
  shown: Pick<Sealed, "slug">[],
): T[] {
  const there = new Set(shown.map((s) => s.slug));
  return (pick(sealed, (l) => l.game === game && l.shelves.includes(shelf)) as T[]).filter((s) => !there.has(s.slug));
}

/** O nome que o link mostra: o mesmo título da página do produto. */
export function sealedLinkName(s: Pick<Sealed, "name" | "headline">): string {
  return s.headline ?? s.name;
}
