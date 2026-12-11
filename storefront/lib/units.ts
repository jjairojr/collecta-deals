// Quantas unidades o carrinho leva, como a barra do checkout mostra ao lado do total.

export function unitCount(lines: readonly { qty: number }[]): number {
  return lines.reduce((sum, l) => sum + l.qty, 0);
}

/** "1 item", "2 itens": a soma das unidades, não das linhas. */
export function unitsLabel(n: number): string {
  return n === 1 ? "1 item" : `${n} itens`;
}
