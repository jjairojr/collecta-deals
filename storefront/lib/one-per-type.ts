import { FORMAT_GUIDE } from "@/lib/sealed-guide";
import type { Sealed } from "@/lib/types";

// G228 (lote 240): em /cartinhas-pokemon e /one-piece-card-game, a lista do alto mostra um
// produto de cada tipo, o mais barato, para caber o que o texto da página promete. A marca de
// destaque da loja continua valendo na inicial e em /pokemon-tcg.

// Os tipos do guia de formatos e os que ele não separa. Baralho e deck são o mesmo tipo.
// O primeiro que combina com o nome vale; produto sem tipo só completa a lista.
const TYPES: RegExp[] = [
  ...FORMAT_GUIDE.filter((f) => f.label !== "Deck").map((f) => f.match),
  /\bdeck\b|\bbaralho\b/i,
  /mini lata/i,
  /double pack/i,
  /\bpromo\b/i,
  /^booster\b(?! (box|bundle|display)\b)/i,
];

/** Acima disto (em centavos), o produto vai para o fim da lista. */
const EXPENSIVE = 100_000;

const byPrice = (a: Sealed, b: Sealed) => a.price - b.price;

/** O mais barato de cada tipo, e o mais barato de todos, mesmo sem tipo: é o "a partir de" do texto. */
function cheapestOfEach(list: Sealed[]): Sealed[] {
  const sorted = [...list].sort(byPrice);
  const seen = new Set<number>();
  return sorted.filter((s, i) => {
    const type = TYPES.findIndex((t) => t.test(s.name));
    const first = type >= 0 && !seen.has(type);
    seen.add(type);
    return i === 0 || first;
  });
}

/**
 * Um de cada tipo, do menor para o maior preço, e depois a ordem de hoje (`list`) até completar
 * `max`. O que custa mais de R$ 1.000 fica no fim, e a pré-venda, depois do que sai agora.
 */
export function onePerType(list: Sealed[], max = 8): Sealed[] {
  const pick = (from: Sealed[], room: number) => {
    const first = cheapestOfEach(from).slice(0, room);
    const rest = from.filter((s) => !first.includes(s));
    const chosen = [...first, ...cheapFirst(rest)].slice(0, room);
    return cheapFirst(chosen);
  };
  const ready = pick(
    list.filter((s) => !s.shipsFrom),
    max,
  );
  return [...ready, ...pick(list.filter((s) => s.shipsFrom), max - ready.length)];
}

function cheapFirst(list: Sealed[]): Sealed[] {
  return [...list.filter((s) => s.price <= EXPENSIVE), ...list.filter((s) => s.price > EXPENSIVE)];
}
