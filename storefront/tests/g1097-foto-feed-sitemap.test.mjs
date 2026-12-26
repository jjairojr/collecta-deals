import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1097: a foto própria da carta sai pelo /foto do site também no feed e no sitemap, como
// no og:image e no JSON-LD (G1094). E o /foto tenta de novo 1 vez num 5xx, com 503 sem
// cache, como o /img (G1091). Só dado inventado; nenhuma consulta sai da máquina.

const API = "https://api-teste.exemplo.invalid";
process.env.STOREFRONT_API = API;
process.env.STOREFRONT_TOKEN = "teste";
const HOST = new URL(API).host;

const carta = (slug, extra) => ({
  sku: `teste|g1097|${slug}`, slug, game: "pokemon", gameLabel: "Pokémon", name: `Carta ${slug}`,
  set: "SV1", number: "001/100", condition: "NM", qty: 1, askBRL: 100, cardBRL: 110, askUSD: 0, ...extra,
});
const SLAB = carta("teste-g1097-slab", { condition: "PSA 10", imageURL: `${API}/api/item-photos/foto-g1097-1.jpg` });
const CDN = carta("teste-g1097-cdn", { imageURL: "https://cdn.exemplo.test/arte-g1097.jpg" });
const ARTE = carta("teste-g1097-arte", { number: "025" });
const SEM_FOTO = carta("teste-g1097-sem-foto", { number: "", noArt: true });
const ESGOTADA = carta("teste-g1097-esgotada", { qty: 0, condition: "PSA 9", imageURL: `${API}/api/item-photos/foto-g1097-2.jpg` });
const SELADO = {
  ...carta("teste-g1097-selado", { imageURL: "https://repositorio.sbrauble.com/selado-g1097.jpg" }),
  kind: "sealed", set: "SEALED", number: "", name: "Caixa de Booster G1097",
};

const CATALOGO = {
  fxRate: 5, count: 5, kits: [], freeShippingMinBRL: 0,
  items: [SLAB, CDN, ARTE, SEM_FOTO, SELADO], soldOut: [ESGOTADA],
};

const realFetch = globalThis.fetch;
const catalogFetch = async (url) => {
  const u = new URL(String(url));
  if (u.pathname === "/api/storefront") {
    return new Response(JSON.stringify(CATALOGO), { headers: { "content-type": "application/json" } });
  }
  return new Response("", { status: 404 });
};
globalThis.fetch = catalogFetch;

const { absoluteURL } = await import("../lib/site.ts");
const { buildFeed } = await import("../lib/feed.ts");
const { default: sitemap } = await import("../app/sitemap.ts");
const { GET: foto } = await import("../app/foto/route.ts");

test.afterEach(() => {
  globalThis.fetch = catalogFetch;
});

const imagem = async (slug) => {
  const linhas = (await sitemap()).filter((u) => new URL(u.url).pathname.endsWith(`/${slug}`));
  assert.equal(linhas.length, 1, slug);
  return linhas[0].images;
};

test("G1097.1 feed: a carta com foto própria leva /foto?item= do site no image_link", async () => {
  const feed = await buildFeed();
  const slab = feed.find((i) => i.link.endsWith(`/carta/${SLAB.slug}`));
  assert.ok(slab, "a slab está no feed");
  assert.equal(slab.imageLink, absoluteURL("/foto?item=foto-g1097-1.jpg"));
  for (const item of feed) {
    assert.ok(!item.imageLink.includes(HOST), item.imageLink);
  }
});

test("G1097.2 feed: arte de fora fica igual; carta sem foto segue fora do feed", async () => {
  const feed = await buildFeed();
  const cdn = feed.find((i) => i.link.endsWith(`/carta/${CDN.slug}`));
  assert.equal(cdn.imageLink, "https://cdn.exemplo.test/arte-g1097.jpg");
  assert.equal(feed.find((i) => i.link.endsWith(`/carta/${SEM_FOTO.slug}`)), undefined);
});

test("G1097.3 sitemap: a foto própria da carta, em estoque ou esgotada, sai pelo /foto do site", async () => {
  assert.deepEqual(await imagem(SLAB.slug), [absoluteURL("/foto?item=foto-g1097-1.jpg")]);
  assert.deepEqual(await imagem(ESGOTADA.slug), [absoluteURL("/foto?item=foto-g1097-2.jpg")]);
  for (const linha of await sitemap()) {
    for (const url of linha.images ?? []) {
      assert.ok(!url.includes(HOST), url);
    }
  }
});

test("G1097.4 sitemap: selado igual ao de antes, arte de fora igual, sem foto sem imagem", async () => {
  const selado = await imagem(SELADO.slug);
  assert.deepEqual(selado, [
    absoluteURL(`/foto?u=${encodeURIComponent("https://repositorio.sbrauble.com/selado-g1097.jpg")}`).replace(/&/g, "&amp;"),
  ]);
  assert.ok(!selado[0].includes("%252F"), "sem codificar duas vezes");
  assert.deepEqual(await imagem(CDN.slug), ["https://cdn.exemplo.test/arte-g1097.jpg"]);
  assert.equal(await imagem(SEM_FOTO.slug), undefined);
});

test("G1097.4b sitemap: a arte do catálogo segue no /img, com & escapado no XML", async () => {
  const [arte] = await imagem(ARTE.slug);
  assert.ok(arte.startsWith(absoluteURL("/img?game=pokemon&amp;set=SV1&amp;number=025")), arte);
  assert.ok(!/&(?!amp;)/.test(arte), arte);
});

// Servidor de mentira para o /foto: cada resposta vale para uma chamada.
function fakeServer(queue) {
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    const next = queue.length > 1 ? queue.shift() : queue[0];
    if (next === "rede") {
      throw new TypeError("fetch failed");
    }
    if (typeof next === "number") {
      return new Response(next === 404 ? "not found" : "bad gateway", { status: next });
    }
    return new Response(next, { status: 200, headers: { "Content-Type": "image/png" } });
  }
  return calls;
}

const FOTO = "http://loja.teste/foto?item=foto-g1097-1.jpg";

test("G1097.5 /foto: dois 502 dão 503 sem cache, e não 404", async () => {
  const calls = fakeServer([502, 502]);
  const res = await foto(new Request(FOTO));
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal(res.headers.get("Retry-After"), "20");
  assert.deepEqual(calls, [`${API}/api/item-photos/foto-g1097-1.jpg`, `${API}/api/item-photos/foto-g1097-1.jpg`]);

  const rede = fakeServer(["rede"]);
  assert.equal((await foto(new Request(FOTO))).status, 503);
  assert.equal(rede.length, 2);
});

test("G1097.6 /foto: o 502 seguido da foto devolve a foto; o 404 segue 404, sem repetir", async () => {
  const png = await (await import("sharp")).default({
    create: { width: 4, height: 4, channels: 3, background: { r: 0, g: 120, b: 0 } },
  })
    .png()
    .toBuffer();
  const calls = fakeServer([502, png]);
  const ok = await foto(new Request(FOTO));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("Content-Type"), "image/webp");
  assert.match(ok.headers.get("Cache-Control"), /s-maxage=604800/);
  assert.equal(calls.length, 2);

  const missing = fakeServer([404]);
  assert.equal((await foto(new Request(FOTO))).status, 404);
  assert.equal(missing.length, 1);
});

test("G1097.7 /foto: endereço que não é foto da loja segue 404, sem consulta", async () => {
  const calls = fakeServer([502]);
  for (const url of [
    "http://loja.teste/foto?item=../segredo",
    "http://loja.teste/foto?u=https%3A%2F%2Fqualquer.exemplo.test%2Fa.jpg",
    "http://loja.teste/foto",
  ]) {
    assert.equal((await foto(new Request(url))).status, 404, url);
  }
  assert.equal(calls.length, 0);
});

test.after(() => {
  globalThis.fetch = realFetch;
});
