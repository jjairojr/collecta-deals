import { KEPT_UNTIL_168B } from "@/lib/kept-until-168b";

const EXTERNAL_PHOTO_HOSTS = ["repositorio.sbrauble.com", "http2.mlstatic.com"];

function backendHost(): string | undefined {
  const base = process.env.STOREFRONT_API;
  if (!base) {
    return undefined;
  }
  try {
    return new URL(base).host;
  } catch {
    return undefined;
  }
}

const ITEM_PHOTO_PATH = "/api/item-photos/";

export function isProxiablePhoto(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return (parsed.protocol === "https:" || parsed.protocol === "http:") && EXTERNAL_PHOTO_HOSTS.includes(parsed.host);
}

function itemPhotoID(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    if (parsed.host !== backendHost() || !parsed.pathname.startsWith(ITEM_PHOTO_PATH)) {
      return undefined;
    }
    const id = parsed.pathname.slice(ITEM_PHOTO_PATH.length);
    return isItemPhotoID(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

export function isItemPhotoID(id: string): boolean {
  return /^[\w-]+\.(jpe?g|png|webp)$/i.test(id);
}

export function itemPhotoSource(id: string): string | undefined {
  const base = process.env.STOREFRONT_API;
  return base && isItemPhotoID(id) ? `${base}${ITEM_PHOTO_PATH}${id}` : undefined;
}

// G804: /foto entrega 900 px (página do produto, Google) ou, quando a lista pede
// com &w=, 480 ou 640 px. Fora desta lista, 900: ninguém escolhe outro tamanho.
export const PHOTO_WIDTH = 900;
export const LIST_PHOTO_WIDTHS = [480, 640] as const;

export function photoWidth(raw: string | null | undefined): number {
  const w = Number(raw);
  return (LIST_PHOTO_WIDTHS as readonly number[]).includes(w) ? w : PHOTO_WIDTH;
}

/**
 * As larguras de uma foto de lista (card da home, da busca, do carrinho), para o
 * navegador escolher pelo tamanho na tela e pela densidade: 480 no celular comum e
 * no computador, 640 na tela de 3x, 900 só se precisar. Só para fotos do /foto.
 */
export function listPhotoSrcSet(url: string | undefined): string | undefined {
  if (!url || !url.startsWith("/foto?")) {
    return undefined;
  }
  return [...LIST_PHOTO_WIDTHS.map((w) => `${url}&w=${w} ${w}w`), `${url} ${PHOTO_WIDTH}w`].join(", ");
}

export function ownPhotoURL(url: string | undefined): string | undefined {
  if (!url) {
    return url;
  }
  const item = itemPhotoID(url);
  if (item) {
    return `/foto?item=${encodeURIComponent(item)}`;
  }
  return isProxiablePhoto(url) ? `/foto?u=${encodeURIComponent(url)}` : url;
}


/**
 * A foto do selado para o Google e para quem compartilha (feed, JSON-LD e
 * og:image): a mesma foto da loja, com a bandeira do idioma do canto coberta
 * (lib/flag-corner.ts). A loja continua mostrando a foto original.
 */
export function listingPhotoURL(slug: string, url: string | undefined): string | undefined {
  if (!url || KEPT_UNTIL_168B.has(slug)) {
    return url;
  }
  return url.startsWith("/foto?") || url.startsWith("/img?") ? `${url}&canto=limpo` : url;
}
