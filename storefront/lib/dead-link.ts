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

// G1186: palavras do endereço que não acham nada ou só estreitam demais, e a busca exige todas.
// O jogo no começo ("pokemon-…") gasta uma das 6 palavras. Estado da carta (nm, sp, mp…) não
// entra na busca e zera o resultado. "foil" acha só a mesma versão, e VER PARECIDOS é para ver as
// outras. Letra solta ("30th-booster-jp-x") casa com o começo de qualquer coisa e não diz nada.
const NOISE = /^(pokemon|onepiece|riftbound|nm|sp|mp|lp|hp|dmg|foil|[a-z])$/;

// G1186: o apóstrofo vira hífen no endereço ("N's Zekrom" → "n-s-zekrom"), e "n s zekrom" não
// acha a carta. Letra solta seguida de "s" volta a ser uma palavra só ("ns"), como a busca lê "N's".
function joinApostrophe(words: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < words.length; i += 1) {
    if (words[i].length === 1 && words[i + 1] === "s") {
      out.push(`${words[i]}s`);
      i += 1;
    } else {
      out.push(words[i]);
    }
  }
  return out;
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
    words = joinApostrophe(words).filter((w) => !NOISE.test(w));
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
