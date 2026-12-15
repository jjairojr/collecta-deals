// Textos das listas para o Google e para as IAs, montados com o que está à venda.
// Antes eram fixos: em 11/12/2026, /singles prometia Lorcana e Gundam, e os
// selados de Riftbound prometiam ETB, blister e decks, sem nenhum em estoque.
import { graderOf } from "@/lib/grade";
import { SEM_JUROS } from "@/lib/payment";
import { stockCount } from "@/lib/preorder";
import { formatWords } from "@/lib/sealed-guide";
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

export function sealedTitle(game: string, list: SealedItem[]): string {
  const words = formatWords(list).words.slice(0, 3);
  if (words.length === 0) {
    return `Selados ${game}`;
  }
  return `Selados ${game}: ${listWords(words)}`;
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
  const stock = sealedStock(game, list, " na Collecta");
  return stock
    ? `${stock}, com lacre original. Pix ou cartão, envio para todo o Brasil e retirada na loja em Goiânia.`
    : `Nenhum produto selado de ${game} em estoque agora na Collecta. Só vendemos produto com lacre original, com envio para todo o Brasil e retirada na loja em Goiânia.`;
}

/** As graduadoras das cartas à venda: "PSA", ou "PSA e CGC". */
export function graderWords(slabs: Pick<Single, "grade">[]): string {
  return listWords(byCount(slabs.flatMap((s) => (s.grade ? [graderOf(s.grade)] : []))));
}

/**
 * Lote 190 (G620): a abertura de /graduadas. O que é slab, a nota máxima e a retirada em
 * Goiânia, sem preço nem parcela. `withCount` é falso na lista filtrada.
 */
export function gradedIntro(slabs: Pick<Single, "grade">[], withCount = true): string {
  const n = slabs.length;
  const count = withCount && n > 0 ? `${n} ${n === 1 ? "slab" : "slabs"} em estoque. ` : "";
  const graders = graderWords(slabs) || "empresa que avalia";
  const top = byCount(slabs.flatMap((s) => (s.grade && /\b10$/.test(s.grade.trim()) ? [`${graderOf(s.grade)} 10`] : [])))[0];
  return (
    `${count}Slab é a carta lacrada pela ${graders} numa caixa de acrílico, com a nota e o número do certificado na etiqueta.` +
    `${top ? ` ${top} é a nota máxima.` : ""} Retire na loja em Goiânia ou receba em todo o Brasil.`
  );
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
  return `${count} em estoque na Collecta: slabs ${graderWords(slabs)}, com foto real de cada uma. ${end}`;
}
