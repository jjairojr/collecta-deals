import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import sharp from "sharp";

process.env.STOREFRONT_API = "https://api.exemplo.test/";
const { artFile, ownArt, artSource, isArtWidth, ART_WIDTHS } = await import("../lib/vitrine-art.ts");
const { GET } = await import("../app/arte/route.ts");
const { FIRST_CARDS, isFirstCard } = await import("../lib/first-cards.ts");

const ARTE = "https://api.exemplo.test/api/storefront/vitrine/img/93b672032e7e77f6.jpg";
const fonte = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("G600: só arte da Vitrine vai pelo site; o resto fica como estava", () => {
  assert.equal(artFile(ARTE), "93b672032e7e77f6.jpg");
  assert.equal(artFile("/api/storefront/vitrine/img/0123456789abcdef.webp"), "0123456789abcdef.webp");
  for (const ruim of [
    "https://api.exemplo.test/api/item-photos/abc.jpg",
    "https://api.exemplo.test/api/storefront/vitrine/img/../segredo.jpg",
    "https://api.exemplo.test/api/storefront/vitrine/img/93B672032E7E77F6.jpg",
    "https://api.exemplo.test/api/storefront/vitrine/img/93b672032e7e77f6.gif",
    "https://repositorio.sbrauble.com/arquivos/x.jpg",
    "",
  ]) {
    assert.equal(artFile(ruim), undefined, ruim);
    assert.equal(ownArt(ruim, [640, 828], 1170), undefined, ruim);
  }
});

test("G600: faixa do celular em 640, 828 e 1170; computador em 1440 e 2880", () => {
  assert.deepEqual(ownArt(ARTE, [640, 828], 1170), {
    src: "/arte?f=93b672032e7e77f6.jpg&w=1170",
    srcSet:
      "/arte?f=93b672032e7e77f6.jpg&w=640 640w, /arte?f=93b672032e7e77f6.jpg&w=828 828w, /arte?f=93b672032e7e77f6.jpg&w=1170 1170w",
  });
  assert.equal(ownArt(ARTE, [1440], 2880).srcSet, "/arte?f=93b672032e7e77f6.jpg&w=1440 1440w, /arte?f=93b672032e7e77f6.jpg&w=2880 2880w");
  // Largura fora da lista, ou maior que o arquivo, não entra; original fora da lista: fica no servidor.
  assert.equal(ownArt(ARTE, [500, 1440], 1170).srcSet, "/arte?f=93b672032e7e77f6.jpg&w=1170 1170w");
  assert.equal(ownArt(ARTE, [640], 1080), undefined);
  assert.deepEqual([...ART_WIDTHS], [640, 828, 1170, 1440, 2880]);
  assert.equal(isArtWidth(1000), false);
});

test("G600: a rota lê a arte do servidor do painel, sem barra dobrada", () => {
  assert.equal(artSource("93b672032e7e77f6.jpg"), ARTE);
  assert.equal(artSource("../x.jpg"), undefined);
});

async function pede(qs, resposta) {
  const pedidos = [];
  globalThis.fetch = async (url) => {
    pedidos.push(String(url));
    return resposta();
  };
  const res = await GET(new Request(`https://www.exemplo.test/arte?${qs}`));
  return { res, pedidos };
}

test("G600: /arte devolve WebP na largura pedida, com cache longo", async () => {
  const jpg = await sharp({ create: { width: 1170, height: 180, channels: 3, background: "#1f3fbf" } }).jpeg().toBuffer();
  const { res, pedidos } = await pede("f=93b672032e7e77f6.jpg&w=828", () => new Response(jpg, { headers: { "Content-Type": "image/jpeg" } }));
  assert.equal(res.status, 200);
  assert.deepEqual(pedidos, [ARTE]);
  assert.equal(res.headers.get("Content-Type"), "image/webp");
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=31536000, s-maxage=31536000, immutable");
  const meta = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
  assert.equal(meta.format, "webp");
  assert.equal(meta.width, 828);
  assert.equal(meta.height, 127);
});

test("G600: /arte não aumenta a arte nem aceita largura, arquivo ou endereço de fora", async () => {
  const jpg = await sharp({ create: { width: 600, height: 92, channels: 3, background: "#000" } }).jpeg().toBuffer();
  const { res } = await pede("f=93b672032e7e77f6.jpg&w=1170", () => new Response(jpg));
  assert.equal((await sharp(Buffer.from(await res.arrayBuffer())).metadata()).width, 600);
  for (const qs of [
    "f=93b672032e7e77f6.jpg&w=1000",
    "f=93b672032e7e77f6.jpg",
    "f=..%2Fsegredo.jpg&w=828",
    "f=https%3A%2F%2Fmal.test%2Fx.jpg&w=828",
    "w=828",
  ]) {
    const { res: r, pedidos } = await pede(qs, () => new Response(jpg));
    assert.equal(r.status, 404, qs);
    assert.deepEqual(pedidos, [], qs);
  }
  const { res: some } = await pede("f=93b672032e7e77f6.jpg&w=828", () => new Response("x", { status: 404 }));
  assert.equal(some.status, 404);
  const { res: caiu } = await pede("f=93b672032e7e77f6.jpg&w=828", () => {
    throw new Error("rede");
  });
  assert.equal(caiu.status, 502);
});

test("G600: a faixa usa /arte, sem preload extra no <head>; o banner da home fica igual", () => {
  const promo = fonte("components/promo/PromoImage.tsx");
  assert.match(promo, /faixa_topo: \{ desktop: \[1440\], mobile: \[640, 828\] \}/);
  assert.doesNotMatch(promo, /OWN_WIDTHS[^;]*banner_home/);
  assert.doesNotMatch(promo, /from "react-dom"/);
  assert.match(promo, /loading=\{priority \? "eager" : "lazy"\}/);
  assert.match(promo, /fetchPriority=\{priority \? "high" : "auto"\}/);
  const layout = fonte("app/layout.tsx");
  assert.match(layout, /slot="faixa_topo"\s+priority/);
});

test("G601: só os 2 primeiros cards de cada lista do topo carregam com prioridade", () => {
  assert.equal(FIRST_CARDS, 2);
  assert.deepEqual([0, 1, 2, 3].map((i) => isFirstCard(i)), [true, true, false, false]);
  assert.deepEqual([0, 1].map((i) => isFirstCard(i, 0)), [false, false]);
  assert.equal(isFirstCard(-1), false);
  assert.match(fonte("components/singles/SinglesBrowse.tsx"), /priority=\{isFirstCard\(i\)\}/);
  assert.match(fonte("components/sealed/SortableSealedGrid.tsx"), /first=\{FIRST_CARDS\}/);
  const busca = fonte("components/search/Results.tsx");
  assert.match(busca, /first=\{FIRST_CARDS\}/);
  assert.match(busca, /first=\{i === 0 \? FIRST_CARDS : 0\}/);
  // Fora do topo (home, guia, "mais produtos", acessórios), nada muda.
  assert.match(fonte("components/SealedGrid.tsx"), /first = 0,/);
  for (const rel of ["components/SingleCard.tsx", "components/SealedCard.tsx"]) {
    assert.match(fonte(rel), /priority = false,/);
    assert.match(fonte(rel), /priority=\{priority\}/);
  }
});

test("#418: a página fica num Fragment com chave dentro do <main>, nunca solta nele", () => {
  const layout = fonte("app/layout.tsx");
  assert.match(layout, /import \{ Fragment \} from "react";/);
  assert.match(layout, /<main className="min-h-\[60vh\]">\s*<Fragment key="pagina">\{children\}<\/Fragment>\s*<\/main>/);
  assert.doesNotMatch(layout, /<main[^>]*>\{children\}<\/main>/);
});
