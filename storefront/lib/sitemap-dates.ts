// G594 (lote 182): a data de cada endereço do sitemap é a mais recente entre a mudança do
// item e a mudança do modelo da página. G1024: a mudança do item é o cadastro (addedAt) ou
// a última mudança que aparece no site (siteChangedAt, gravado pelo servidor). A data do
// modelo é fixa no código: o lote que muda a cara de um tipo de página atualiza a data dele
// aqui. Nunca "agora" em toda leitura,
// senão o Google deixa de confiar na data.

/** Último dia em que cada tipo de página mudou (AAAA-MM-DD). */
export const MODEL_UPDATED = {
  /** A home. */
  home: "2026-12-14",
  /** Listas: /singles, jogo, coleção, páginas 2+, /selado, prateleiras, acessórios, hubs. */
  lista: "2026-12-14",
  /** Página de produto: /carta, /selado/<slug>, /acessorio. G1169: título novo das cartas em 25/12. */
  produto: "2026-12-25",
  /** Página de guia: /guia/<slug>. */
  guia: "2026-12-14",
} as const;

export type PageModel = keyof typeof MODEL_UPDATED;

function time(at: string | Date | undefined): number {
  if (at === undefined || at === "") {
    return NaN;
  }
  return new Date(at).getTime();
}

/**
 * G1024: a mais recente entre as datas do item (addedAt e siteChangedAt), no texto
 * original. Data vazia ou quebrada não conta. Sem nenhuma válida, fica `undefined`, e a
 * página leva a data do modelo. Nunca cria data: só escolhe uma que veio do servidor.
 */
export function newestItemDate<T extends string | Date>(...dates: (T | undefined)[]): T | undefined {
  let chosen: T | undefined;
  for (const at of dates) {
    const t = time(at);
    if (!Number.isNaN(t) && (chosen === undefined || t > time(chosen))) {
      chosen = at;
    }
  }
  return chosen;
}

/**
 * G1101: a data de uma lista é a mudança mais recente entre os itens dela, em estoque ou
 * esgotados (cadastro ou última mudança no site), nunca antes da data do modelo nem
 * depois de `now`. Lista sem item com data fica com a data do modelo, como antes.
 */
export function listLastModified(
  items: Iterable<{ addedAt?: string; siteChangedAt?: string }>,
  now: Date = new Date(),
): string {
  let newest: string | undefined;
  for (const it of items) {
    newest = newestItemDate(newest, it.addedAt, it.siteChangedAt);
  }
  return pageLastModified("lista", newest, now);
}

/**
 * A mais recente entre a data do item (addedAt, updated do guia) e a do modelo, nunca
 * depois de `now`. Devolve o texto original da data escolhida, para não mudar o formato
 * que o Google já lê.
 */
export function pageLastModified(
  model: PageModel,
  itemAt: string | Date | undefined,
  now: Date = new Date(),
): string {
  const modelAt = MODEL_UPDATED[model];
  const item = time(itemAt);
  let chosen: string | Date = modelAt;
  if (!Number.isNaN(item) && item > time(modelAt)) {
    chosen = itemAt as string | Date;
  }
  if (time(chosen) > now.getTime()) {
    return now.toISOString();
  }
  return typeof chosen === "string" ? chosen : chosen.toISOString();
}
