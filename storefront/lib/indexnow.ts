import { gradedGames, type Catalog } from "@/lib/catalog";
import { GAME_HUBS } from "@/lib/game-hubs";
import { GUIDES, guidePath } from "@/lib/guides";
import { collectionPath, liveCollections } from "@/lib/sealed-guide";
import { MODEL_UPDATED, newestItemDate, pageLastModified } from "@/lib/sitemap-dates";

// G1030: a lista que o IndexNow recebe por dia. A página de produto usa a mesma data do
// sitemap (pageLastModified, com o item e o modelo). A data do item tem hora e conta nas
// 26 h do cron diário. A data do modelo é só o dia, então conta em 48 h: quando o modelo da
// página de produto muda, todas as páginas de produto vão no cron seguinte ao deploy,
// também a que mudou na madrugada do dia do modelo e já passou das 26 h.

/** O cron roda uma vez por dia (vercel.json); a margem cobre atraso do cron. */
export const ITEM_WINDOW_MS = 26 * 60 * 60 * 1000;
/** A data do modelo é o dia, sem hora: 48 h cobrem o cron seguinte ao deploy. */
export const MODEL_WINDOW_MS = 48 * 60 * 60 * 1000;
/** Limite do IndexNow por pedido. */
export const BATCH = 10_000;

function within(at: string | undefined, now: number, windowMs: number): boolean {
  if (!at) {
    return false;
  }
  const t = Date.parse(at);
  return Number.isFinite(t) && now - t <= windowMs;
}

type ProductLike = { slug: string; addedAt?: string; siteChangedAt?: string };

/** A página de produto entrou ou mudou desde o último cron, pela mesma data do sitemap. */
export function productChanged(p: ProductLike, now: number): boolean {
  const at = pageLastModified("produto", newestItemDate(p.addedAt, p.siteChangedAt), new Date(now));
  return within(at, now, ITEM_WINDOW_MS) || within(MODEL_UPDATED.produto, now, MODEL_WINDOW_MS);
}

export type IndexNowCounts = {
  fixas: number;
  cartas: number;
  selados: number;
  acessorios: number;
  esgotados: number;
  guias: number;
};

/**
 * Os caminhos do envio do dia, sem repetição. As entradas, os hubs e as listas vão todo
 * dia, porque mudam com o estoque. Carta, selado, acessório e esgotado só vão quando
 * entraram ou mudaram (ou quando o modelo da página de produto mudou). Guia, pelo updated.
 */
export function indexNowPaths(catalog: Catalog, now: number): { paths: string[]; counts: IndexNowCounts } {
  const { singles, sealed, accessories, soldOut, games } = catalog;
  const fixas = [
    "/",
    "/selado",
    "/singles",
    "/cartinhas-pokemon",
    ...GAME_HUBS.map((h) => h.path),
    ...games.map((g) => `/singles/${g.id}`),
    ...[...new Set(sealed.map((s) => s.game))].map((g) => `/selado/${g}`),
    ...[...gradedGames(catalog)].map((g) => `/graduadas/${g}`),
    ...liveCollections(sealed).map(({ collection }) => collectionPath(collection)),
  ];
  const changed = (list: ProductLike[], prefix: string) =>
    list.filter((p) => productChanged(p, now)).map((p) => `${prefix}${p.slug}`);
  const cartas = changed(singles, "/carta/");
  const selados = changed(sealed, "/selado/");
  const acessorios = changed(accessories, "/acessorio/");
  const esgotados = [
    ...changed(soldOut.singles, "/carta/"),
    ...changed(soldOut.sealed, "/selado/"),
    ...changed(soldOut.accessories, "/acessorio/"),
  ];
  const guias = GUIDES.filter((g) => within(g.updated, now, ITEM_WINDOW_MS)).map((g) => guidePath(g));
  const paths = [...new Set([...fixas, ...cartas, ...selados, ...acessorios, ...esgotados, ...guias])];
  return {
    paths,
    counts: {
      fixas: new Set(fixas).size,
      cartas: cartas.length,
      selados: selados.length,
      acessorios: acessorios.length,
      esgotados: esgotados.length,
      guias: guias.length,
    },
  };
}
