// Textos das listas para o Google e para as IAs, montados com o que está à venda.
// Antes eram fixos: em 11/12/2026, /singles prometia Lorcana e Gundam, e os
// selados de Riftbound prometiam ETB, blister e decks, sem nenhum em estoque.
import { graderOf } from "@/lib/grade";
import { SEM_JUROS } from "@/lib/payment";
import { stockCount } from "@/lib/preorder";
import { formatWords } from "@/lib/sealed-guide";
import { DESCRIPTION_MAX, firstFit, TITLE_MAX } from "@/lib/titles";
import type { Sealed, Single } from "@/lib/types";

/** "Pokémon, One Piece e Riftbound" */
export function listWords(words: string[]): string {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} e ${words[words.length - 1]}`;
}

/** Os valores sem repetição, do mais comum ao menos comum. */
function byCount(values: string[]): string[] {
  const count = new Map<string, number>();
  for (const v of values) {
    count.set(v, (count.get(v) ?? 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([v]) => v);
}

const BUY = `Pix ou cartão em até 6x${SEM_JUROS} e envio para todo o Brasil.`;

export function singlesDescription(singles: Pick<Single, "gameLabel">[], page?: number): string {
  if (singles.length === 0) {
    return `Cartas avulsas de TCG, conferidas uma a uma. Nenhuma em estoque agora. ${BUY}`;
  }
  const games = listWords(byCount(singles.map((s) => s.gameLabel)));
  const cards = `${singles.length} ${singles.length === 1 ? "carta avulsa" : "cartas avulsas"} de ${games}`;
  return page === undefined
    ? `${cards} em estoque, conferidas uma a uma. ${BUY}`
    : `Página ${page} do catálogo de ${cards} na Collecta. Pix ou cartão e envio para todo o Brasil.`;
}

type SealedItem = Pick<Sealed, "name" | "shipsFrom">;

// G1223 V18-3: a forma curta de uma palavra, para o título caber em 60.
const SHORT_WORD: Record<string, string> = { "kit colecionável": "kit", "kit de pré-lançamento": "kit" };

/** "Selados One Piece: booster box, deck e kit colecionável", até 60 com o " | Collecta" do layout. */
export function sealedTitle(game: string, list: SealedItem[]): string {
  const words = formatWords(list).words.slice(0, 3);
  if (words.length === 0) {
    return `Selados ${game}`;
  }
  // Acima de 60, a palavra vira a forma curta ("kit colecionável" → "kit"); se ainda passar, sai a última.
  const short = [...new Set(words.map((w) => SHORT_WORD[w] ?? w))];
  const options = [words, short, ...[2, 1].map((n) => short.slice(0, n))].map((w) => `Selados ${game}: ${listWords(w)}`);
  return firstFit(options, TITLE_MAX - " | Collecta".length);
}

// G1223 V18-4: a forma curta de um formato na description, antes de um formato sair da lista.
const SHORT_LIST_WORD: Record<string, string> = { ...SHORT_WORD, "combo de pacotes": "combo" };

/**
 * G1223 V18-4: a contagem e os formatos à venda, com um dos finais (`ends`, do mais longo ao
 * mais curto), até 155. Para no primeiro que cabe. A contagem encolhe ("produtos selados" vira
 * "selados" e, sem pré-venda, o " em estoque" sai) e o final fica mais curto; com `keepEnd`, a
 * contagem encolhe antes do final, como na coleção ("9 selados de Reinado Delta na Collecta:
 * … Lacre original, Pix ou cartão…"), e sem ele o final encolhe antes, como na lista do jogo.
 * Depois o formato vira a forma curta ("combo de pacotes" → "combo") e, por último, saem
 * formatos do fim da lista, com "outros itens". Sem estoque, null.
 */
export function sealedStockFit(game: string, list: SealedItem[], ends: string[], keepEnd = false): string | null {
  if (list.length === 0) {
    return null;
  }
  const inStock = stockCount(list, "selado", "selados", ` de ${game}`);
  const counts = [
    `${stockCount(list, "produto selado", "produtos selados", ` de ${game}`)} na Collecta`,
    `${inStock} na Collecta`,
    ...(list.some((i) => i.shipsFrom) ? [] : [`${inStock.replace(/ em estoque$/, "")} na Collecta`]),
  ];
  const { words, rest } = formatWords(list);
  const short = [...new Set(words.map((w) => SHORT_LIST_WORD[w] ?? w))];
  const full = words.length === 0 ? [""] : [listWords(rest ? [...words, "outros itens"] : words), listWords(rest ? [...short, "outros itens"] : short)];
  const cut = short.slice(1).map((_, i) => listWords([...short.slice(0, short.length - 1 - i), "outros itens"]));
  const text = (w: string, e: string, c: string) => `${c}${w ? `: ${w}` : ""}${e}`;
  const tries = (w: string) =>
    keepEnd ? ends.flatMap((e) => counts.map((c) => text(w, e, c))) : counts.flatMap((c) => ends.map((e) => text(w, e, c)));
  const options = keepEnd
    ? [...ends.flatMap((e) => full.flatMap((w) => counts.map((c) => text(w, e, c)))), ...cut.flatMap(tries)]
    : [...full, ...cut].flatMap(tries);
  return firstFit(options, DESCRIPTION_MAX);
}

/** "19 produtos selados de One Piece em estoque: booster box, deck, case e outros itens", ou nada sem estoque. */
export function sealedStock(game: string, list: SealedItem[], place = ""): string | null {
  if (list.length === 0) {
    return null;
  }
  const count = `${stockCount(list, "produto selado", "produtos selados", ` de ${game}`)}${place}`;
  const { words, rest } = formatWords(list);
  return words.length === 0 ? count : `${count}: ${listWords(rest ? [...words, "outros itens"] : words)}`;
}

export function sealedDescription(game: string, list: SealedItem[]): string {
  const ends = [
    ", com lacre original. Pix ou cartão, envio para todo o Brasil e retirada na loja em Goiânia.",
    ", com lacre original. Envio para todo o Brasil ou retirada em Goiânia.",
    ", com lacre original. Envio para todo o Brasil.",
  ];
  return (
    sealedStockFit(game, list, ends) ??
    `Nenhum produto selado de ${game} em estoque agora na Collecta. Só vendemos produto com lacre original, com envio para todo o Brasil e retirada na loja em Goiânia.`
  );
}

/** As graduadoras das cartas à venda: "PSA", ou "PSA e CGC". */
export function graderWords(slabs: Pick<Single, "grade">[]): string {
  return listWords(byCount(slabs.flatMap((s) => (s.grade ? [graderOf(s.grade)] : []))));
}

export function gradedTitle(game: string, slabs: Pick<Single, "grade">[]): string {
  return `Cartas ${game} graduadas${slabs.length > 0 ? `: slabs ${graderWords(slabs)}` : ""}`;
}

export function gradedDescription(game: string, slabs: Pick<Single, "grade">[]): string {
  const end = `Pix ou cartão em até 6x${SEM_JUROS}, envio para todo o Brasil ou retirada em Goiânia.`;
  if (slabs.length === 0) {
    return `Nenhuma carta ${game} graduada em estoque agora na Collecta. ${end}`;
  }
  const count = `${slabs.length} ${slabs.length === 1 ? "carta" : "cartas"} ${game} ${slabs.length === 1 ? "graduada" : "graduadas"}`;
  // G1223 V18-4: até 155 com o "6x"; saíram "em estoque" e "de cada uma".
  return `${count} na Collecta: slabs ${graderWords(slabs)} com foto real. ${end}`;
}
