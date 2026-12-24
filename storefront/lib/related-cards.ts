// Os blocos no fim da página da carta. Até 11/12/2026, "mesma carta, outra
// variante" comparava só o número: a Charizard ex 199 oferecia a Psyduck 199.
import { baseCardName } from "@/lib/sets";
import type { Single } from "@/lib/types";

type Card = Pick<Single, "game" | "set" | "number" | "name" | "slug" | "price">;

/**
 * O nome sem variante nem pontuação: "Ivern - Nurturer" e "Ivern, Nurturer" são a mesma.
 * Lote 247: o código do One Piece colado no fim do nome também sai ("Monkey.D.Dragon -
 * OP07-015" e "Monkey.D.Dragon (015)"), senão a esgotada não acha a irmã à venda.
 */
function nameKey(name: string): string {
  return baseCardName(name)
    .replace(/\s+-\s+[A-Z]{2,4}\d{0,2}-\d{3}$/i, "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * O número sem a marca da variante. Em One Piece ele já diz a carta, mesmo
 * reimpressa em outra coleção (OP09-004 e OP09-004-AA). Nos outros jogos o número
 * se repete a cada coleção, então a coleção entra junto. Em Riftbound a letra no
 * fim é a arte alternativa (68 e 68A).
 */
function numberKey(card: Card): string {
  const number = card.number.trim().toUpperCase();
  if (card.game === "onepiece") {
    return number.match(/^[A-Z]+\d*-\d+/)?.[0] ?? number;
  }
  const own = number.split("/")[0].replace(/^0+(?=.)/, "");
  return `${card.set.toUpperCase()} ${card.game === "riftbound" ? own.replace(/(\d)[A-Z*]$/, "$1") : own}`;
}

export interface RelatedCards<T> {
  /** A mesma carta em outra variante, idioma ou condição. */
  versions: T[];
  /** Outras cartas do mesmo personagem. */
  sameName: T[];
  /** Outras cartas da mesma coleção. */
  sameSet: T[];
}

export function relatedCards<T extends Card>(card: Card, singles: T[], limit = 8): RelatedCards<T> {
  const name = nameKey(card.name);
  const number = numberKey(card);
  const others = singles.filter((s) => s.game === card.game && s.slug !== card.slug);
  const named = others.filter((s) => nameKey(s.name) === name);
  const isVersion = (s: T) => card.number.trim() !== "" && numberKey(s) === number;
  return {
    versions: named.filter(isVersion),
    sameName: named.filter((s) => !isVersion(s)).slice(0, limit),
    sameSet: others
      .filter((s) => s.set === card.set && nameKey(s.name) !== name)
      .sort((a, b) => b.price - a.price)
      .slice(0, limit),
  };
}
