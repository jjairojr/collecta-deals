// Textos das listas para o Google e para as IAs, montados com o que está à venda.
// Antes eram fixos: em 11/12/2026, /singles prometia Lorcana e Gundam, e os
// selados de Riftbound prometiam ETB, blister e decks, sem nenhum em estoque.
import { gradeText, graderOf } from "@/lib/grade";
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
 * G1123: as notas das cartas à venda, com a graduadora na frente: "PSA 10 e PSA 9".
 * Graduadora mais comum primeiro e, dentro dela, da nota maior para a menor. Com 3 notas
 * ou mais, a graduadora vira faixa ("PSA 8 a 10"). Mais de 3 itens, ou nota sem número,
 * dá null: aí o texto fica só com a graduadora.
 */
export function gradeWords(slabs: Pick<Single, "grade">[]): string | null {
  const grades = new Map<string, Map<number, string>>();
  for (const grader of byCount(slabs.flatMap((s) => (s.grade ? [graderOf(s.grade)] : [])))) {
    grades.set(grader, new Map());
  }
  for (const s of slabs) {
    if (!s.grade) {
      continue;
    }
    const grader = graderOf(s.grade);
    const num = gradeText(s.grade).slice(grader.length).trim();
    if (!/^\d+(\.\d+)?$/.test(num)) {
      return null;
    }
    grades.get(grader)?.set(Number(num), num);
  }
  const items: string[] = [];
  for (const [grader, nums] of grades) {
    const desc = [...nums.entries()].sort((a, b) => b[0] - a[0]).map(([, text]) => text);
    if (desc.length >= 3) {
      items.push(`${grader} ${desc[desc.length - 1]} a ${desc[0]}`);
    } else {
      items.push(...desc.map((n) => `${grader} ${n}`));
    }
  }
  return items.length > 0 && items.length <= 3 ? listWords(items) : null;
}

/** O que vai depois de "slabs": as notas, ou só a graduadora. */
function slabWords(slabs: Pick<Single, "grade">[], grades: boolean): string {
  const words = (grades && gradeWords(slabs)) || graderWords(slabs);
  return `${slabs.length === 1 ? "slab" : "slabs"} ${words}`;
}

/** G1123: acima disso o title sem a marca volta a ter só a graduadora. */
const GRADED_TITLE_MAX = 60;
/** G1123: acima disso o Google corta a description. */
const GRADED_DESCRIPTION_MAX = 155;

export function gradedTitle(game: string, slabs: Pick<Single, "grade">[]): string {
  if (slabs.length === 0) {
    return `Cartas ${game} graduadas`;
  }
  const title = `Cartas ${game} graduadas: ${slabWords(slabs, true)}`;
  return title.length <= GRADED_TITLE_MAX ? title : `Cartas ${game} graduadas: ${slabWords(slabs, false)}`;
}

export function gradedDescription(game: string, slabs: Pick<Single, "grade">[]): string {
  const end = `Pix ou cartão em até 6x${SEM_JUROS}, envio para todo o Brasil ou retirada em Goiânia.`;
  if (slabs.length === 0) {
    return `Nenhuma carta ${game} graduada em estoque agora na Collecta. ${end}`;
  }
  const count = `${slabs.length} ${slabs.length === 1 ? "carta" : "cartas"} ${game} ${slabs.length === 1 ? "graduada" : "graduadas"}`;
  // Acima de 155: primeiro sai a retirada; depois, as notas voltam a ser só a graduadora.
  const tries = [
    `${count}: ${slabWords(slabs, true)} com foto real. ${end}`,
    `${count}: ${slabWords(slabs, true)} com foto real. ${BUY}`,
  ];
  return tries.find((t) => t.length <= GRADED_DESCRIPTION_MAX) ?? `${count}: ${slabWords(slabs, false)} com foto real. ${BUY}`;
}
