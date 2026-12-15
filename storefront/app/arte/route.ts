// Lote 186 (G600): a arte da tela Vitrine (faixa do topo) pelo domínio do site, em
// WebP e na largura pedida. O arquivo vem do servidor, que dá a cada arte um nome
// novo: a resposta pode ficar no cache para sempre.
import sharp from "sharp";
import { artSource, isArtWidth } from "@/lib/vitrine-art";

export const revalidate = 86400;

async function toWebp(body: ArrayBuffer, width: number): Promise<Buffer | null> {
  try {
    return await sharp(Buffer.from(body)).resize({ width, withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
  } catch {
    return null;
  }
}

export async function GET(req: Request): Promise<Response> {
  const params = new URL(req.url).searchParams;
  const width = Number(params.get("w"));
  const source = artSource(params.get("f") ?? "");
  if (!source || !isArtWidth(width)) {
    return new Response("not found", { status: 404 });
  }
  try {
    const res = await fetch(source, { next: { revalidate: 86400 } });
    if (!res.ok) {
      return new Response("not found", { status: 404 });
    }
    const body = await res.arrayBuffer();
    const webp = await toWebp(body, width);
    return new Response(webp ? new Uint8Array(webp) : body, {
      headers: {
        "Content-Type": webp ? "image/webp" : (res.headers.get("Content-Type") ?? "image/jpeg"),
        "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable",
      },
    });
  } catch {
    return new Response("upstream error", { status: 502 });
  }
}
