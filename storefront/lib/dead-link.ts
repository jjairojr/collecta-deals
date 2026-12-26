// G1181: na página que não existe, o endereço já diz o que a pessoa queria.
// Produto: as palavras do endereço viram a busca. Coleção: o botão leva às cartas do jogo.
// Qualquer outro endereço fica com a tela de sempre (null).

const PRODUCT = /^\/(selado|carta|acessorio)\/([^/]+)/;
const COLLECTION = /^\/singles\/(pokemon|onepiece|riftbound)\/colecao\//;
const MAX_WORDS = 6;

const GAME_LABEL: Record<string, string> = {
  pokemon: "POKEMON",
  onepiece: "ONE PIECE",
  riftbound: "RIFTBOUND",
};

export type DeadLink =
  | { kind: "product"; term: string }
  | { kind: "collection"; game: string; label: string; href: string };

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

export function deadLinkFor(pathname: string | null | undefined): DeadLink | null {
  if (!pathname) {
    return null;
  }
  const product = PRODUCT.exec(pathname);
  if (product) {
    let words = decode(product[2]).toLowerCase().split(/[-\s]+/).filter(Boolean);
    // Em carta, o fim do endereço é coleção e número ("sv99-999"), que a busca não acha.
    if (product[1] === "carta") {
      words = words.filter((w) => !/\d/.test(w));
    }
    const term = words.slice(0, MAX_WORDS).join(" ");
    return term ? { kind: "product", term } : null;
  }
  const collection = COLLECTION.exec(pathname);
  if (collection) {
    const game = collection[1];
    return { kind: "collection", game, label: `VER CARTAS ${GAME_LABEL[game]}`, href: `/singles/${game}` };
  }
  return null;
}
