// plain é o texto sem acento e em minúscula, para comparar o que a pessoa digita.
export function plain(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

// finds diz se o texto tem todas as palavras da busca, em qualquer ordem. Busca vazia acha tudo.
export function finds(text: string, query: string): boolean {
  const inside = plain(text);
  return plain(query)
    .split(/\s+/)
    .every((word) => inside.includes(word));
}
