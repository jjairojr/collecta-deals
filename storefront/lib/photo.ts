import { KEPT_UNTIL_168B } from "@/lib/kept-until-168b";

const LIGA_PHOTO_HOST = "repositorio.sbrauble.com";
const EXTERNAL_PHOTO_HOSTS = [LIGA_PHOTO_HOST, "http2.mlstatic.com"];

/**
 * G1012: a foto vem da Liga, direto ou pelo /foto?u=. Essas fotos já são 5:7 com margem
 * branca e a bandeira, então o quadro baixo do celular mostra o produto pequeno.
 */
export function isLigaPhoto(url: string | undefined): boolean {
  if (!url) {
    return false;
  }
  const target = url.startsWith("/foto?") ? (new URLSearchParams(url.slice("/foto?".length)).get("u") ?? "") : url;
  try {
    return new URL(target).host === LIGA_PHOTO_HOST;
  } catch {
    return false;
  }
}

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
