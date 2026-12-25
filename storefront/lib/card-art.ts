// A arte de carta que passa pelo /img vem do servidor (/api/card-image). Para
// coleção nova (OP18, EB05, algumas japonesas) o servidor ainda não tem a arte e
// responde 404: a página da carta mostrava a foto quebrada para o Google, no
// og:image e no JSON-LD (G542). Aqui a página pergunta antes e, sem arte,
// fica com as listras, sem imagem no og:image e no JSON-LD.
//
// A consulta é a mesma URL e as mesmas opções do /img (app/img/route.ts), então
// cai na mesma cópia guardada pelo Next e não pede a arte de novo ao servidor.
// Só um 404 claro tira a arte: erro de rede ou 5xx mantém a foto, que no
// navegador já volta às listras se não carregar (ArtPlaceholder).
// G1091: num 5xx (o servidor reiniciando) tenta de novo 1 vez (fetchUpstream).
import { fetchUpstream } from "@/lib/upstream";

export async function cardArtMissing(imageURL: string | undefined): Promise<boolean> {
  const base = process.env.STOREFRONT_API;
  if (!imageURL || !base || !imageURL.startsWith("/img?")) {
    return false;
  }
  const query = new URLSearchParams(imageURL.slice("/img?".length)).toString();
  const res = await fetchUpstream(`${base}/api/card-image?${query}`, { next: { revalidate: 86400 } });
  return res?.status === 404;
}

/** O item com a arte só quando ela existe. */
export async function withCardArt<T extends { imageURL?: string }>(item: T): Promise<T> {
  return (await cardArtMissing(item.imageURL)) ? { ...item, imageURL: undefined } : item;
}
