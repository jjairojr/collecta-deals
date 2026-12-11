import assert from "node:assert/strict";
import test from "node:test";
import "./hooks.mjs";

const VELHO = "2026-11-01T12:00:00Z";
const MEIO = "2026-11-20T12:00:00Z";
const NOVO = "2026-12-11T12:00:00Z";
const CODIGO_VELHO = "0000000000017";
const CODIGO_NOVO = "0000000000024";

const TIPOS = {
  sealed: { game: "pokemon", gameLabel: "Pokémon", kind: "sealed", name: "Caixa de Booster X", set: "SEALED", number: "" },
  accessories: { game: "", gameLabel: "", kind: "accessory", name: "Fichário X", set: "ACESSORIO", number: "" },
};
const lote = (tipo, addedAt, gtin) => ({
  ...TIPOS[tipo], sku: `${tipo}-x`, slug: `${tipo}-x`, qty: 2, askBRL: 100, cardBRL: 115, askUSD: 0, addedAt, gtin,
  imageURL: "https://exemplo.test/foto.jpg",
});

process.env.STOREFRONT_API = "https://api.exemplo.test";
const { loadCatalog } = await import("../lib/catalog.ts");
const { sealedProductJsonLd, accessoryProductJsonLd } = await import("../lib/seo.ts");
const google = await import("../app/feed/google.xml/route.ts");

// O código que sai no catálogo, nos dados do Google da página e no feed: tem de ser um só.
async function codigo(tipo, ...items) {
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ fxRate: 5, count: items.length, items, soldOut: [], kits: [] }), {
      headers: { "content-type": "application/json" },
    });
  const lista = (await loadCatalog())[tipo];
  assert.equal(lista.length, 1, "um produto só");
  const { gtin } = lista[0];
  const pagina = tipo === "sealed" ? sealedProductJsonLd(lista[0]) : accessoryProductJsonLd(lista[0]);
  assert.equal(pagina.gtin, gtin);
  const feed = await (await google.GET()).text();
  assert.equal(feed.match(/<g:gtin>(.*?)<\/g:gtin>/)?.[1], gtin);
  assert.equal(feed.includes("<g:identifier_exists>no</g:identifier_exists>"), !gtin);
  return gtin;
}

// A ordem em que o servidor manda os lotes não pode mudar a resposta.
async function nasDuasOrdens(tipo, a, b, esperado) {
  assert.equal(await codigo(tipo, a, b), esperado);
  assert.equal(await codigo(tipo, b, a), esperado);
}

for (const tipo of Object.keys(TIPOS)) {
  test(`${tipo}: lote novo sem código não apaga o que já estava no ar`, () =>
    nasDuasOrdens(tipo, lote(tipo, NOVO), lote(tipo, VELHO, CODIGO_VELHO), CODIGO_VELHO));

  test(`${tipo}: os dois com código, vale o do mais novo`, () =>
    nasDuasOrdens(tipo, lote(tipo, NOVO, CODIGO_NOVO), lote(tipo, VELHO, CODIGO_VELHO), CODIGO_NOVO));

  test(`${tipo}: nenhum com código, o site não inventa`, () =>
    nasDuasOrdens(tipo, lote(tipo, NOVO), lote(tipo, VELHO), undefined));
}

test("três lotes: o mais novo sem código, vale o mais novo dos outros, em qualquer ordem", async () => {
  const lotes = [lote("sealed", VELHO, CODIGO_VELHO), lote("sealed", MEIO, CODIGO_NOVO), lote("sealed", NOVO)];
  for (const [a, b, c] of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    assert.equal(await codigo("sealed", lotes[a], lotes[b], lotes[c]), CODIGO_NOVO);
  }
});

test("lote sem data de entrada não passa na frente de um com data", () =>
  nasDuasOrdens("sealed", lote("sealed", undefined, CODIGO_NOVO), lote("sealed", VELHO, CODIGO_VELHO), CODIGO_VELHO));
