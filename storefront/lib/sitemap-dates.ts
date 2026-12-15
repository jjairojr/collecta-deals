// G594 (lote 182): a data de cada endereço do sitemap é a mais recente entre a mudança do
// item e a mudança do modelo da página. A data do modelo é fixa no código: o lote que muda
// a cara de um tipo de página atualiza a data dele aqui. Nunca "agora" em toda leitura,
// senão o Google deixa de confiar na data.

/** Último dia em que cada tipo de página mudou (AAAA-MM-DD). */
export const MODEL_UPDATED = {
  /** A home. */
  home: "2026-12-15",
  /** Listas: /singles, jogo, coleção, páginas 2+, /selado, prateleiras, acessórios, hubs. */
  lista: "2026-12-15",
  /** Página de produto: /carta, /selado/<slug>, /acessorio. */
  produto: "2026-12-14",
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
