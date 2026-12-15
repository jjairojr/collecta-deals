// Lote 186 (G601): nas listas (cartas avulsas, selados e busca), a foto do 1º card é
// o maior elemento da 1ª tela do celular. Os 2 primeiros (a 1ª linha no celular)
// carregam já, com prioridade alta; o resto segue "preguiçoso", como antes.
export const FIRST_CARDS = 2;

/** O card na posição `index` da lista (a partir de 0) carrega com prioridade? */
export function isFirstCard(index: number, first = FIRST_CARDS): boolean {
  return index >= 0 && index < first;
}
