import sharp from "sharp";
import { coverFlags } from "@/lib/flag-corner";
import { isProxiablePhoto, itemPhotoSource } from "@/lib/photo";
import { fetchUpstream } from "@/lib/upstream";

export const revalidate = 86400;

const MAX_WIDTH = 900;

async function toWebp(body: ArrayBuffer, cleanCorner: boolean): Promise<Buffer | null> {
  try {
    const input = Buffer.from(body);
    // "canto=limpo": a foto do feed e do JSON-LD, sem a bandeira do idioma (G542b).
    return await sharp(cleanCorner ? await coverFlags(input) : input)
      .resize({ width: MAX_WIDTH, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    return null;
  }
}

export async function GET(req: Request): Promise<Response> {
  const params = new URL(req.url).searchParams;
  const item = params.get("item");
  const external = params.get("u");
  const source = item ? itemPhotoSource(item) : external && isProxiablePhoto(external) ? external : undefined;
  if (!source) {
    return new Response("not found", { status: 404 });
  }
  // G1097: como no /img (G1091), um 5xx tenta de novo 1 vez. Se ainda falhar, 503 sem
  // cache: um 404 aqui dizia ao Google que a foto do feed e do sitemap não existe.
  const res = await fetchUpstream(source, { next: { revalidate: 86400 } });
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
    const webp = await toWebp(body, params.get("canto") === "limpo");
    return new Response(webp ? new Uint8Array(webp) : body, {
      headers: {
        "Content-Type": webp ? "image/webp" : (res.headers.get("Content-Type") ?? "image/jpeg"),
        "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800",
      },
    });
  } catch {
    return new Response("upstream error", { status: 502 });
  }
}
