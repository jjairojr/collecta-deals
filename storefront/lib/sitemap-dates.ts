// G594 (lote 182): a data de cada endereço do sitemap é a mais recente entre a mudança do
// item e a mudança do modelo da página. A data do modelo é fixa no código: o lote que muda
// a cara de um tipo de página atualiza a data dele aqui. Nunca "agora" em toda leitura,
// senão o Google deixa de confiar na data.

/** Último dia em que cada tipo de página mudou (AAAA-MM-DD). */
export const MODEL_UPDATED = {
  /** A home. */
  home: "2026-12-14",
  /** Listas: /singles, jogo, coleção, páginas 2+, /selado, prateleiras, acessórios, hubs. */
  lista: "2026-12-14",
  /** Página de produto: /carta, /selado/<slug>, /acessorio. */
  produto: "2026-12-14",
  /** Página de guia: /guia/<slug>. */
  guia: "2026-12-14",
} as const;

export type PageModel = keyof typeof MODEL_UPDATED;

/**
 * G827 (lote 263): a data de uma página só, quando um lote muda o que ela mostra sem
 * mudar o modelo de todas. Chave: o caminho da página. Nunca vale para os outros produtos.
 */
export const PAGE_UPDATED: Record<string, string> = {
  /** Lote 263: nome de exibição do booster 30 Anos JP no título, h1 e JSON-LD. */
  "/selado/pokemon-30th-booster-jp": "2026-12-19",
};

/** A mais recente entre a data do item e a da página (PAGE_UPDATED), se houver. */
export function itemOrPageAt(path: string, itemAt: string | Date | undefined): string | Date | undefined {
  const pageAt = PAGE_UPDATED[path];
  if (pageAt === undefined) {
    return itemAt;
  }
  const item = time(itemAt);
  return !Number.isNaN(item) && item >= time(pageAt) ? itemAt : pageAt;
}

function time(at: string | Date | undefined): number {
  if (at === undefined || at === "") {
    return NaN;
  }
  return new Date(at).getTime();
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
