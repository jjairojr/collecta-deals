// #435 O1 (Designer 22/12): a fila de ordem das cartas rola de lado no celular, e o botão
// aceso ("Maior preço", "Menor preço") podia abrir fora da tela. Ao abrir, a fila rola só
// na horizontal até ele ficar inteiro, com 16 px de folga à esquerda. Se ele já está
// inteiro na fila, não muda nada.
export const SORT_ROW_GAP = 16;

type Box = { left: number; right: number };

/** O scrollLeft novo da fila, ou undefined quando o botão aceso já está inteiro. */
export function sortRowScroll(row: Box & { scrollLeft: number }, button: Box): number | undefined {
  if (button.left >= row.left && button.right <= row.right) return undefined;
  return Math.max(0, Math.round(row.scrollLeft + button.left - row.left - SORT_ROW_GAP));
}
