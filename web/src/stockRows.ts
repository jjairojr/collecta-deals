// Anúncios desenha só as primeiras linhas da lista e o resto sob demanda (G1237).
// Cada linha tem campos de preço, caixas e foto: com 500 itens, desenhar tudo a
// cada busca limpa ou ordem nova trava a tela. A busca e os filtros continuam
// olhando o estoque inteiro; só o desenho é que começa cortado.
export const ROW_LIMIT = 200;

// shownRows corta a lista em limit linhas. keepId, o item que acabou de chegar do
// cadastro, entra mesmo além do corte, para a tela conseguir rolar até ele.
export function shownRows<T extends { id: string }>(list: T[], limit: number, keepId?: string): T[] {
  if (list.length <= limit) {
    return list;
  }
  const at = keepId ? list.findIndex((t) => t.id === keepId) : -1;
  return list.slice(0, Math.max(limit, at + 1));
}

// O corte de Anúncios e a lista a que ele vale: a busca, os filtros e a ordem.
export interface RowLimit {
  key: string;
  n: number;
}

// rowLimitFor: uma lista nova começa no corte inicial e esquece o "Mostrar mais" da
// anterior. Voltar à lista de antes, como ao limpar a busca, também começa no corte
// (G1249): antes, o "Mostrar mais" antigo voltava junto com a busca vazia.
export function rowLimitFor(prev: RowLimit, key: string): RowLimit {
  return prev.key === key ? prev : { key, n: ROW_LIMIT };
}

// moreRows é quantas linhas o botão "Mostrar mais" acrescenta agora.
export function moreRows(shown: number, total: number): number {
  return Math.min(ROW_LIMIT, Math.max(0, total - shown));
}

// rowsNote explica o corte. Sem corte, não diz nada.
export function rowsNote(shown: number, total: number): string | null {
  return shown < total ? `Mostrando ${shown} de ${total}. A busca e os filtros alcançam o resto na hora.` : null;
}

// bulkHiddenNote avisa que um botão em massa também vale para as linhas que ainda
// não estão desenhadas: ele age na lista inteira, como antes do corte.
export function bulkHiddenNote(shown: number, total: number): string | null {
  const rest = total - shown;
  if (rest <= 0) {
    return null;
  }
  return rest === 1
    ? "Inclui 1 item da lista que ainda não aparece na tela."
    : `Inclui ${rest} itens da lista que ainda não aparecem na tela.`;
}
