import type { MetadataRoute } from "next";
import { loadCatalog } from "@/lib/catalog";
import { pageCount } from "@/lib/paging";
import { categoryPath, liveCategories } from "@/lib/accessory-guide";
import { GAME_HUBS } from "@/lib/game-hubs";
import { GUIDES, guidePath } from "@/lib/guides";
import { collectionPath, liveCollections, liveShelves, shelfPath } from "@/lib/sealed-guide";
import { setsOf } from "@/lib/sets";
import { ownPhotoURL } from "@/lib/photo";
import { absoluteURL } from "@/lib/site";
import { newestItemDate, pageLastModified } from "@/lib/sitemap-dates";
import { keepsOld, type SitemapEntry } from "@/lib/sitemap-unique";

export const revalidate = 3600;

function xmlSafe(url: string): string {
  return url.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { singles, sealed, accessories, soldOut, games, live } =
    await loadCatalog();
  // G594: cada endereço com a data mais recente entre o item e o modelo da página
  // (lib/sitemap-dates.ts). Páginas fixas (loja, frete, termos...) seguem sem data.
  const now = new Date();
  const listAt = pageLastModified("lista", undefined, now);
  const urls: MetadataRoute.Sitemap = [
    { url: absoluteURL("/"), lastModified: pageLastModified("home", undefined, now), changeFrequency: "daily", priority: 1 },
    { url: absoluteURL("/singles"), lastModified: listAt, changeFrequency: "daily", priority: 0.9 },
    { url: absoluteURL("/selado"), lastModified: listAt, changeFrequency: "daily", priority: 0.9 },
    { url: absoluteURL("/loja"), changeFrequency: "monthly", priority: 0.8 },
    { url: absoluteURL("/torneios"), changeFrequency: "weekly", priority: 0.8 },
    { url: absoluteURL("/cartinhas-pokemon"), lastModified: listAt, changeFrequency: "daily", priority: 0.9 },
    {
      url: absoluteURL("/politica-de-devolucao"),
      changeFrequency: "yearly",
      priority: 0.3,
    },
    { url: absoluteURL("/frete"), changeFrequency: "yearly", priority: 0.3 },
    { url: absoluteURL("/termos"), changeFrequency: "yearly", priority: 0.3 },
    { url: absoluteURL("/privacidade"), changeFrequency: "yearly", priority: 0.3 },
    { url: absoluteURL("/sobre"), changeFrequency: "yearly", priority: 0.3 },
    { url: absoluteURL("/guia"), lastModified: pageLastModified("guia", undefined, now), changeFrequency: "weekly", priority: 0.7 },
    ...GUIDES.map((g) => ({
      url: absoluteURL(guidePath(g)),
      lastModified: pageLastModified("guia", g.updated, now),
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
  ];
  if (live && accessories.length > 0) {
    urls.push({
      url: absoluteURL("/acessorios"),
      lastModified: listAt,
      changeFrequency: "daily",
      priority: 0.9,
    });
  }
  if (!live) {
    return urls;
  }
  for (let n = 2; n <= pageCount(singles.length); n += 1) {
    urls.push({
      url: absoluteURL(`/singles/pagina/${n}`),
      lastModified: listAt,
      changeFrequency: "daily",
      priority: 0.6,
    });
  }
  for (const g of games) {
    for (const s of setsOf(singles, g.id)) {
      urls.push({
        url: absoluteURL(`/singles/${g.id}/colecao/${s.slug}`),
        lastModified: listAt,
        changeFrequency: "daily",
        priority: 0.7,
      });
      for (let n = 2; n <= pageCount(s.count); n += 1) {
        urls.push({
          url: absoluteURL(`/singles/${g.id}/colecao/${s.slug}/pagina/${n}`),
          lastModified: listAt,
          changeFrequency: "daily",
          priority: 0.5,
        });
      }
    }
  }
  for (const g of games) {
    if (singles.some((s) => s.game === g.id && s.grade)) {
      urls.push({
        url: absoluteURL(`/graduadas/${g.id}`),
        lastModified: listAt,
        changeFrequency: "daily",
        priority: 0.8,
      });
    }
  }
  for (const g of games) {
    urls.push({
      url: absoluteURL(`/singles/${g.id}`),
      lastModified: listAt,
      changeFrequency: "daily",
      priority: 0.8,
    });
    for (let n = 2; n <= pageCount(g.count); n += 1) {
      urls.push({
        url: absoluteURL(`/singles/${g.id}/pagina/${n}`),
        lastModified: listAt,
        changeFrequency: "daily",
        priority: 0.6,
      });
    }
  }
  const sealedGames = [...new Set(sealed.map((s) => s.game))];
  for (const id of sealedGames) {
    urls.push({
      url: absoluteURL(`/selado/${id}`),
      lastModified: listAt,
      changeFrequency: "daily",
      priority: 0.8,
    });
  }
  for (const hub of GAME_HUBS) {
    if (singles.some((s) => s.game === hub.game) || sealed.some((s) => s.game === hub.game)) {
      urls.push({ url: absoluteURL(hub.path), lastModified: listAt, changeFrequency: "daily", priority: 0.9 });
    }
  }
  for (const { shelf } of liveShelves(sealed)) {
    urls.push({ url: absoluteURL(shelfPath(shelf)), lastModified: listAt, changeFrequency: "daily", priority: 0.8 });
  }
  for (const { category } of liveCategories(accessories)) {
    urls.push({ url: absoluteURL(categoryPath(category)), lastModified: listAt, changeFrequency: "daily", priority: 0.7 });
  }
  for (const { collection } of liveCollections(sealed)) {
    urls.push({
      url: absoluteURL(collectionPath(collection)),
      lastModified: listAt,
      changeFrequency: "daily",
      priority: 0.8,
    });
  }
  // G563: o mesmo endereço pode vir duas vezes (a mesma carta esgotada em dois cadastros,
  // de meses diferentes). Fica um só: o em estoque antes do esgotado, senão o mais recente.
  const seen = new Map<string, number>();
  // G1024: a última mudança no site de quem ficou com o endereço (fora da escolha do G563).
  const changed = new Map<number, string | undefined>();
  const product = (
    path: string,
    p: { imageURL?: string; addedAt?: string; siteChangedAt?: string },
    priority: number,
  ) => {
    const entry: SitemapEntry = {
      url: absoluteURL(path),
      lastModified: p.addedAt,
      changeFrequency: "weekly",
      priority,
      // G1097: a foto pelo /foto do site, a mesma do feed e do og:image (G1094).
      images: p.imageURL ? [xmlSafe(absoluteURL(ownPhotoURL(p.imageURL)!))] : undefined,
    };
    const at = seen.get(entry.url);
    if (at === undefined) {
      seen.set(entry.url, urls.length);
      changed.set(urls.length, p.siteChangedAt);
      urls.push(entry);
      return;
    }
    if (keepsOld(urls[at], entry)) {
      return;
    }
    urls[at] = entry;
    changed.set(at, p.siteChangedAt);
  };
  for (const s of singles) {
    product(`/carta/${s.slug}`, s, 0.7);
  }
  for (const s of sealed) {
    product(`/selado/${s.slug}`, s, 0.7);
  }
  for (const a of accessories) {
    product(`/acessorio/${a.slug}`, a, 0.7);
  }
  for (const s of soldOut.singles) {
    product(`/carta/${s.slug}`, s, 0.4);
  }
  for (const s of soldOut.sealed) {
    product(`/selado/${s.slug}`, s, 0.4);
  }
  for (const a of soldOut.accessories) {
    product(`/acessorio/${a.slug}`, a, 0.4);
  }
  // A escolha do G563 acima usa o addedAt de cada cadastro; só depois entram a última
  // mudança no site (G1024) e a data do modelo.
  for (const at of seen.values()) {
    const itemAt = newestItemDate(urls[at].lastModified, changed.get(at));
    urls[at] = { ...urls[at], lastModified: pageLastModified("produto", itemAt, now) };
  }
  return urls.map((u) => ({ ...u, url: xmlSafe(u.url) }));
}
