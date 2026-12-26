// plain é o texto sem acento e em minúscula, para comparar o que a pessoa digita.
export function plain(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

// searchWords é a busca sem acento, palavra por palavra. A lista calcula uma vez por tecla.
export function searchWords(query: string): string[] {
  return plain(query).split(/\s+/);
}

// hasWords é o finds com o texto já passado por plain: a lista prepara o texto de cada
// item uma vez por leitura, e não a cada tecla (G1232).
export function hasWords(plainText: string, words: string[]): boolean {
  return words.every((word) => plainText.includes(word));
}

// finds diz se o texto tem todas as palavras da busca, em qualquer ordem. Busca vazia acha tudo.
export function finds(text: string, query: string): boolean {
  return hasWords(plain(text), searchWords(query));
}
