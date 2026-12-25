// Proxies card-art requests to the Go backend so the backend host never appears
// in the browser. Only used for cards without a public TCGplayer product image
// (e.g. Pokémon or unmatched cards); those with a productID load straight from
// the TCGplayer CDN.
import sharp from "sharp";
import { coverFlags } from "@/lib/flag-corner";
import { fetchUpstream } from "@/lib/upstream";

export const revalidate = 86400;

const MAX_WIDTH = 600;

async function toWebp(body: ArrayBuffer, cleanCorner: boolean): Promise<Buffer | null> {
  try {
    const input = Buffer.from(body);
    // "canto=limpo": a foto do feed e do JSON-LD, sem a bandeira do idioma (G542b).
    return await sharp(cleanCorner ? await coverFlags(input) : input)
      .resize({ width: MAX_WIDTH, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
  } catch {
    return null;
  }
}

export async function GET(req: Request): Promise<Response> {
  const base = process.env.STOREFRONT_API;
  if (!base) {
    return new Response("storefront api not configured", { status: 500 });
  }
  const incoming = new URL(req.url);
  const cleanCorner = incoming.searchParams.get("canto") === "limpo";
  incoming.searchParams.delete("canto");
  const target = `${base}/api/card-image?${incoming.searchParams.toString()}`;
  // G1091: num 5xx (o servidor reiniciando) tenta de novo 1 vez. Se ainda falhar,
  // responde 503 sem cache: um 404 aqui dizia "não tem arte" ao Google e ao navegador.
  const res = await fetchUpstream(target, { next: { revalidate: 86400 } });
  if (res === null || res.status >= 500) {
    return new Response("upstream error", {
      status: 503,
      headers: { "Cache-Control": "no-store", "Retry-After": "20" },
    });
  }
  try {
    if (!res.ok) {
      return new Response("not found", { status: 404 });
    }
    const body = await res.arrayBuffer();
    const webp = await toWebp(body, cleanCorner);
    return new Response(webp ? new Uint8Array(webp) : body, {
      headers: {
        "Content-Type": webp ? "image/webp" : (res.headers.get("Content-Type") ?? "image/jpeg"),
        "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      },
    });
  } catch {
    return new Response("upstream error", { status: 502 });
  }
}
