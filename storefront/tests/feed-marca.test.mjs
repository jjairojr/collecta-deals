import assert from "node:assert/strict";
import test from "node:test";
import "./hooks.mjs";

const acessorio = (id, name) => ({
  sku: id, slug: id, game: "", gameLabel: "", kind: "accessory", number: "", name, set: "ACESSORIO",
  qty: 2, imageURL: `https://exemplo.test/${id}.jpg`, askBRL: 5000, askUSD: 0, cardBRL: 5500,
});
const selado = {
  ...acessorio("booster-box-radiance", "Booster Box Radiance"), game: "riftbound", gameLabel: "Riftbound", kind: "sealed", set: "Radiance",
};
process.env.STOREFRONT_API = "https://api.exemplo.test";
globalThis.fetch = async () =>
  new Response(JSON.stringify({
    fxRate: 5, count: 3, soldOut: [], kits: [], freeShippingMinBRL: 0,
    items: [acessorio("central-shield", "Central Shield - Matte: Roxo"), acessorio("gem-box", "GEM Commander Box - Preto / Azul"), selado],
  }), { headers: { "content-type": "application/json" } });

const { buildFeed } = await import("../lib/feed.ts");
const google = await import("../app/feed/google.xml/route.ts");
const meta = await import("../app/feed/meta.csv/route.ts");

test("feed: marca do acessório é o fabricante conhecido, ou nenhuma", async () => {
  const marcas = Object.fromEntries((await buildFeed()).map((i) => [i.id, i.brand]));
  assert.deepEqual(marcas, { "booster-box-radiance": "Riot Games", "central-shield": "Central", "gem-box": undefined });
});

test("feed do Google: sem fabricante, sem a linha de marca; o resto do item continua", async () => {
  const xml = await (await google.GET()).text();
  const item = (id) => xml.split("<item>").find((b) => b.includes(`<g:id>${id}</g:id>`));
  assert.doesNotMatch(xml, /<g:brand>(Collecta|ACESSORIO|undefined)?<\/g:brand>/i);
  assert.match(item("central-shield"), /<g:brand>Central<\/g:brand>/);
  assert.doesNotMatch(item("gem-box"), /g:brand/);
  for (const campo of ["title", "link", "description", "g:image_link", "g:availability", "g:price", "g:condition", "g:identifier_exists", "g:google_product_category", "g:product_type"]) {
    assert.match(item("gem-box"), new RegExp(`<${campo}>[^<]+</${campo}>`), campo);
  }
});

test("catálogo do Meta: toda linha tem marca, porque ele exige", async () => {
  const linhas = (await (await meta.GET()).text()).trim().split("\n");
  const coluna = JSON.parse(`[${linhas[0]}]`).indexOf("brand");
  const marcas = linhas.slice(1).map((l) => JSON.parse(`[${l}]`)[coluna]);
  assert.deepEqual(marcas.sort(), ["Central", "Collecta", "Riot Games"]);
});
