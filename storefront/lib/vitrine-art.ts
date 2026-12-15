// Lote 186 (G600): a faixa do topo é a maior imagem da 1ª tela no produto e no
// /selado. A arte continua vindo do painel (tela Vitrine), mas o navegador a pede
// ao próprio site (/arte), já em WebP e na largura da tela: sem abrir conexão com
// o domínio do servidor e com ~1/4 do peso no celular. Nada de arquivo fixo aqui.

/** Nome do arquivo que o servidor dá à arte (o mesmo filtro de lib/vitrine.ts). */
const ART_FILE = /^[0-9a-f]{16}\.(webp|jpg|png)$/;
const ART_PATH = "/api/storefront/vitrine/img/";

/** Larguras que a rota /arte gera: só estas, para o cache não guardar outras. */
export const ART_WIDTHS = [640, 828, 1170, 1440, 2880] as const;

/** Arquivo da arte num endereço do servidor, ou undefined se não for uma arte da Vitrine. */
export function artFile(url: string): string | undefined {
  let path: string;
  try {
    path = new URL(url, "http://x").pathname;
  } catch {
    return undefined;
  }
  if (!path.startsWith(ART_PATH)) {
    return undefined;
  }
  const file = path.slice(ART_PATH.length);
  return ART_FILE.test(file) ? file : undefined;
}

export function isArtWidth(w: number): boolean {
  return (ART_WIDTHS as readonly number[]).includes(w);
}

/** Endereço da arte pelo site, numa largura de ART_WIDTHS. */
export function ownArtURL(file: string, width: number): string {
  return `/arte?f=${file}&w=${width}`;
}

/**
 * A arte pelo site: `src` na largura original e `srcSet` com as larguras pedidas
 * menores que ela. Sem arte da Vitrine (ou com largura original fora de ART_WIDTHS),
 * devolve undefined e quem chama usa o endereço do servidor, como antes.
 */
export function ownArt(
  url: string,
  widths: readonly number[],
  original: number,
): { src: string; srcSet: string } | undefined {
  const file = artFile(url);
  if (!file || !isArtWidth(original)) {
    return undefined;
  }
  const all = [...widths.filter((w) => isArtWidth(w) && w < original), original];
  return { src: ownArtURL(file, original), srcSet: all.map((w) => `${ownArtURL(file, w)} ${w}w`).join(", ") };
}

/** Endereço da arte no servidor (de onde a rota /arte lê). */
export function artSource(file: string): string | undefined {
  const base = process.env.STOREFRONT_API;
  return base && ART_FILE.test(file) ? `${base.replace(/\/$/, "")}${ART_PATH}${file}` : undefined;
}
