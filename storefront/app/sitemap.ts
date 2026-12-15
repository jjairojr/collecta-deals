import type { MetadataRoute } from "next";
import { loadCatalog } from "@/lib/catalog";
import { pageCount } from "@/lib/paging";
import { categoryPath, liveCategories } from "@/lib/accessory-guide";
import { GAME_HUBS } from "@/lib/game-hubs";
import { GUIDES, guidePath } from "@/lib/guides";
import { SITE_PACKS, packAsSealed } from "@/lib/site-pages";
import { collectionPath, liveCollections, liveShelves, shelfPath } from "@/lib/sealed-guide";
import { setsOf } from "@/lib/sets";
import { absoluteURL } from "@/lib/site";
import { keepsOld, type SitemapEntry } from "@/lib/sitemap-unique";

export const revalidate = 3600;

function xmlSafe(url: string): string {
  return url.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { singles, sealed, accessories, soldOut, games, live } =
    await loadCatalog();
  const urls: MetadataRoute.Sitemap = [
    { url: absoluteURL("/"), changeFrequency: "daily", priority: 1 },
    { url: absoluteURL("/singles"), changeFrequency: "daily", priority: 0.9 },
    { url: absoluteURL("/selado"), changeFrequency: "daily", priority: 0.9 },
    { url: absoluteURL("/loja"), changeFrequency: "monthly", priority: 0.8 },
    { url: absoluteURL("/torneios"), changeFrequency: "weekly", priority: 0.8 },
    { url: absoluteURL("/cartinhas-pokemon"), changeFrequency: "daily", priority: 0.9 },
    {
      url: absoluteURL("/politica-de-devolucao"),
      changeFrequency: "yearly",
      priority: 0.3,
    },
    { url: absoluteURL("/frete"), changeFrequency: "yearly", priority: 0.3 },
    { url: absoluteURL("/termos"), changeFrequency: "yearly", priority: 0.3 },
    { url: absoluteURL("/privacidade"), changeFrequency: "yearly", priority: 0.3 },
    { url: absoluteURL("/sobre"), changeFrequency: "yearly", priority: 0.3 },
    { url: absoluteURL("/guia"), changeFrequency: "weekly", priority: 0.7 },
    ...GUIDES.map((g) => ({
      url: absoluteURL(guidePath(g)),
      lastModified: g.updated,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
  ];
  if (live && accessories.length > 0) {
    urls.push({
      url: absoluteURL("/acessorios"),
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
      changeFrequency: "daily",
      priority: 0.6,
    });
  }
  for (const g of games) {
    for (const s of setsOf(singles, g.id)) {
      urls.push({
        url: absoluteURL(`/singles/${g.id}/colecao/${s.slug}`),
        changeFrequency: "daily",
        priority: 0.7,
      });
      for (let n = 2; n <= pageCount(s.count); n += 1) {
        urls.push({
          url: absoluteURL(`/singles/${g.id}/colecao/${s.slug}/pagina/${n}`),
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
        changeFrequency: "daily",
        priority: 0.8,
      });
    }
  }
  for (const g of games) {
    urls.push({
      url: absoluteURL(`/singles/${g.id}`),
      changeFrequency: "daily",
      priority: 0.8,
    });
    for (let n = 2; n <= pageCount(g.count); n += 1) {
      urls.push({
        url: absoluteURL(`/singles/${g.id}/pagina/${n}`),
        changeFrequency: "daily",
        priority: 0.6,
      });
    }
  }
  const sealedGames = [...new Set(sealed.map((s) => s.game))];
  for (const id of sealedGames) {
    urls.push({
      url: absoluteURL(`/selado/${id}`),
      changeFrequency: "daily",
      priority: 0.8,
    });
  }
  for (const hub of GAME_HUBS) {
    if (singles.some((s) => s.game === hub.game) || sealed.some((s) => s.game === hub.game)) {
      urls.push({ url: absoluteURL(hub.path), changeFrequency: "daily", priority: 0.9 });
    }
  }
  for (const { shelf } of liveShelves(sealed)) {
    urls.push({ url: absoluteURL(shelfPath(shelf)), changeFrequency: "daily", priority: 0.8 });
  }
  for (const { category } of liveCategories(accessories)) {
    urls.push({ url: absoluteURL(categoryPath(category)), changeFrequency: "daily", priority: 0.7 });
  }
  for (const { collection } of liveCollections(sealed)) {
    urls.push({
      url: absoluteURL(collectionPath(collection)),
      changeFrequency: "daily",
      priority: 0.8,
    });
  }
  // G563: o mesmo endereço pode vir duas vezes (a mesma carta esgotada em dois cadastros,
  // de meses diferentes). Fica um só: o em estoque antes do esgotado, senão o mais recente.
  const seen = new Map<string, number>();
  const product = (
    path: string,
    p: { imageURL?: string; addedAt?: string },
    priority: number,
  ) => {
    const entry: SitemapEntry = {
      url: absoluteURL(path),
      lastModified: p.addedAt,
      changeFrequency: "weekly",
      priority,
      images: p.imageURL ? [xmlSafe(absoluteURL(p.imageURL))] : undefined,
    };
    const at = seen.get(entry.url);
    if (at === undefined) {
      seen.set(entry.url, urls.length);
      urls.push(entry);
      return;
    }
    if (keepsOld(urls[at], entry)) {
      return;
    }
    urls[at] = entry;
  };
  for (const s of singles) {
    product(`/carta/${s.slug}`, s, 0.7);
  }
  for (const s of sealed) {
    product(`/selado/${s.slug}`, s, 0.7);
    // Lote 168b: o kit do site entra junto do produto dele, enquanto há kit inteiro.
    for (const pack of SITE_PACKS.filter((p) => p.base === s.slug)) {
      if (!packAsSealed(pack, s).soldOut) {
        product(`/selado/${pack.slug}`, s, 0.7);
      }
    }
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
  return urls.map((u) => ({ ...u, url: xmlSafe(u.url) }));
}
