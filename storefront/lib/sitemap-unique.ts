import type { MetadataRoute } from "next";

export type SitemapEntry = MetadataRoute.Sitemap[number];

// G563: dois itens no mesmo endereço do sitemap. Vale o de prioridade maior (em estoque
// antes de esgotado) e, entre iguais, o mais recente.
export function keepsOld(old: SitemapEntry, next: SitemapEntry): boolean {
  const a = old.priority ?? 0;
  const b = next.priority ?? 0;
  if (a !== b) {
    return a > b;
  }
  return when(old.lastModified) >= when(next.lastModified);
}

// "2026-07-25T03:42:56-03:00" e "2026-07-25T06:42:56Z" são a mesma hora: compara a data, não o texto.
function when(at: SitemapEntry["lastModified"]): number {
  const t = at === undefined ? NaN : new Date(at).getTime();
  return Number.isNaN(t) ? 0 : t;
}
