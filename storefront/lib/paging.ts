export const SINGLES_PAGE_SIZE = 24;

export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / SINGLES_PAGE_SIZE));
}

/** O endereço da página N de uma lista: a 1ª é a própria base. */
export function pagePath(base: string, page: number): string {
  return page === 1 ? base : `${base}/pagina/${page}`;
}

/**
 * O número de /pagina/[n]. Só algarismos valem: "2.0", " 2" e "1e1" não.
 * `redirect` diz que o endereço certo é outro: /pagina/1 (a 1ª página mora na base)
 * e "02" (a página 2 tem um endereço só). Usado nas 4 rotas de /pagina/[n].
 */
export function parsePage(n: string): { page: number; redirect: boolean } | null {
  if (!/^\d{1,6}$/.test(n)) {
    return null;
  }
  const page = Number(n);
  if (page < 1) {
    return null;
  }
  return { page, redirect: page === 1 || String(page) !== n };
}
