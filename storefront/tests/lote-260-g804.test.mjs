import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import sharp from "sharp";

// Lote 260, G804: as listas pedem a foto do /foto em 480 ou 640 px, não em 900.

const src = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

const { photoWidth, listPhotoSrcSet } = await import("../lib/photo.ts");

test("G804: /foto só aceita 480 e 640; o resto fica em 900", () => {
  assert.equal(photoWidth("480"), 480);
  assert.equal(photoWidth("640"), 640);
  for (const raw of [null, undefined, "", "900", "481", "100", "5000", "abc", "-480"]) {
    assert.equal(photoWidth(raw), 900, String(raw));
  }
});

test("G804: a lista pede 480, 640 e 900 só para fotos do /foto", () => {
  assert.equal(
    listPhotoSrcSet("/foto?item=a.jpg"),
    "/foto?item=a.jpg&w=480 480w, /foto?item=a.jpg&w=640 640w, /foto?item=a.jpg 900w",
  );
  assert.equal(listPhotoSrcSet("/img?x=1"), undefined);
  assert.equal(listPhotoSrcSet("https://images.tcdn.com.br/a.jpg"), undefined);
  assert.equal(listPhotoSrcSet(undefined), undefined);
});

test("G804: a 390 com DPR 3 o card pede pelo menos 3x a largura na tela", () => {
  // Card da grade a 390: metade da tela menos margens (~170 px) cabe em 50vw = 195 px.
  // 195 x 3 = 585 px: o navegador escolhe a de 640, maior que os ~510 px na tela.
  const art = src("components/ui/ArtPlaceholder.tsx");
  assert.match(art, /LIST_SIZES = "\(min-width: 1024px\) 320px, \(min-width: 640px\) 33vw, 50vw"/);
  assert.ok(195 * 3 <= 640 && 170 * 3 <= 640);
  // No computador (1440), o card tem ~295 px: 320 cobre, 640 na tela de 2x.
  assert.ok(295 <= 320 && 295 * 2 <= 640);
});

test("G804: as listas pedem a foto menor, a página do produto não", () => {
  for (const file of [
    "components/SealedCard.tsx",
    "components/SingleCard.tsx",
    "components/home/HeroCarousel.tsx",
    "components/search/SoldOutResults.tsx",
    "components/cart/CompleteWith.tsx",
    "components/cart/CartView.tsx",
    "components/cart/SoldOutLines.tsx",
    "components/sealed/AlsoInCollection.tsx",
  ]) {
    assert.match(src(file), /<ArtPlaceholder[^>]*\blist\b[^>]*\/>/s, file);
  }
  for (const file of ["components/product/SealedDetailView.tsx", "components/product/SingleDetailView.tsx"]) {
    assert.doesNotMatch(src(file), /<ArtPlaceholder[^/]*\blist\b/s, file);
  }
});

test("G804: o next/image continua com o mesmo sizes (sem transformação nova na Vercel)", () => {
  const art = src("components/ui/ArtPlaceholder.tsx");
  assert.match(art, /OPTIMIZER_SIZES = "\(min-width: 1024px\) 240px, \(min-width: 640px\) 30vw, 45vw"/);
  assert.match(art, /sizes=\{sizes \?\? OPTIMIZER_SIZES\}/);
});

test("G804: /foto entrega 480, 640 e 900 px de largura", async (t) => {
  const big = await sharp({ create: { width: 1200, height: 1680, channels: 3, background: "#e0e0ff" } }).jpeg().toBuffer();
  const realFetch = globalThis.fetch;
  const before = process.env.STOREFRONT_API;
  process.env.STOREFRONT_API = "https://api.exemplo.test";
  globalThis.fetch = async () => new Response(big, { status: 200, headers: { "Content-Type": "image/jpeg" } });
  t.after(() => {
    globalThis.fetch = realFetch;
    if (before === undefined) delete process.env.STOREFRONT_API;
    else process.env.STOREFRONT_API = before;
  });
  const { GET } = await import("../app/foto/route.ts");
  const width = async (query) => {
    const res = await GET(new Request(`https://www.exemplo.test/foto?item=abc-1.jpg${query}`));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Content-Type"), "image/webp");
    return (await sharp(Buffer.from(await res.arrayBuffer())).metadata()).width;
  };
  assert.equal(await width(""), 900);
  assert.equal(await width("&w=480"), 480);
  assert.equal(await width("&w=640"), 640);
  assert.equal(await width("&w=2000"), 900);
});
