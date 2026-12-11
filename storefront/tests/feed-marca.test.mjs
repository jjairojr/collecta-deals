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
// Nomes do catálogo: começam com "GEM" depois da etiqueta de idioma e são Pokémon.
const pokemon = (id, name) => ({ ...acessorio(id, name), game: "pokemon", gameLabel: "Pokémon", kind: "sealed", set: "SEALED" });
const gemPack = pokemon("gem-pack", "(CHN) Caixa de Booster - GEM Pack Vol.4");
const gemBadge = pokemon("gem-badge", "(CHN) Gem Badge Vol. 2");
process.env.STOREFRONT_API = "https://api.exemplo.test";
globalThis.fetch = async () =>
  new Response(JSON.stringify({
    fxRate: 5, count: 6, soldOut: [], kits: [], freeShippingMinBRL: 0,
    items: [acessorio("central-shield", "Central Shield - Matte: Roxo"), acessorio("gem-box", "GEM Commander Box - Preto / Azul"), acessorio("sem-fabricante", "Toploader 35pt"), selado, gemPack, gemBadge],
  }), { headers: { "content-type": "application/json" } });

const { buildFeed } = await import("../lib/feed.ts");
const google = await import("../app/feed/google.xml/route.ts");
const meta = await import("../app/feed/meta.csv/route.ts");

test("feed: marca do acessório é o fabricante conhecido, ou nenhuma", async () => {
  const marcas = Object.fromEntries((await buildFeed()).map((i) => [i.id, i.brand]));
  assert.deepEqual(marcas, {
    "booster-box-radiance": "Riot Games", "gem-pack": "The Pokémon Company", "gem-badge": "The Pokémon Company",
    "central-shield": "Central", "gem-box": "GEM Acessórios", "sem-fabricante": undefined,
  });
});

test("feed do Google: sem fabricante, sem a linha de marca; o resto do item continua", async () => {
  const xml = await (await google.GET()).text();
  const item = (id) => xml.split("<item>").find((b) => b.includes(`<g:id>${id}</g:id>`));
  assert.doesNotMatch(xml, /<g:brand>(Collecta|ACESSORIO|undefined)?<\/g:brand>/i);
  assert.match(item("central-shield"), /<g:brand>Central<\/g:brand>/);
  assert.match(item("gem-box"), /<g:brand>GEM Acessórios<\/g:brand>/);
  assert.doesNotMatch(item("sem-fabricante"), /g:brand/);
  for (const campo of ["title", "link", "description", "g:image_link", "g:availability", "g:price", "g:condition", "g:identifier_exists", "g:google_product_category", "g:product_type"]) {
    assert.match(item("sem-fabricante"), new RegExp(`<${campo}>[^<]+</${campo}>`), campo);
  }
});

test("catálogo do Meta: toda linha tem marca, porque ele exige", async () => {
  const linhas = (await (await meta.GET()).text()).trim().split("\n");
  const coluna = JSON.parse(`[${linhas[0]}]`).indexOf("brand");
  const marcas = linhas.slice(1).map((l) => JSON.parse(`[${l}]`)[coluna]);
  assert.deepEqual(marcas.sort(), ["Central", "Collecta", "GEM Acessórios", "Riot Games", "The Pokémon Company", "The Pokémon Company"]);
});

const { accessoryBrand, accessoryProductJsonLd, sealedProductJsonLd } = await import("../lib/seo.ts");

test("GEM Acessórios vale só para acessório, nunca para GEM Pack ou Gem Badge", () => {
  for (const name of ["GEM Fichário Couro 3x3 - Verde", "GEM Shield Dual Matte - Mint", "GEM Commander Premium Dice Box - Preto / Roxo"]) {
    assert.equal(accessoryBrand({ kind: "accessory", name }), "GEM Acessórios");
  }
  // Mesmo com o nome começando por GEM: quem decide é o tipo.
  for (const name of ["GEM Pack Vol.4", "Gem Badge Vol. 2"]) {
    assert.equal(accessoryBrand({ kind: "sealed", name }), undefined);
    const ld = sealedProductJsonLd({ kind: "sealed", slug: "x", sku: "x", game: "pokemon", gameLabel: "Pokémon", name, price: 1000 });
    assert.equal(ld.brand.name, "The Pokémon Company");
  }
});

test("a página do acessório diz a marca ao Google, e sem fabricante conhecido não diz", () => {
  const ld = (name) => accessoryProductJsonLd({ kind: "accessory", slug: "x", sku: "x", game: "", gameLabel: "", name, price: 1000 });
  assert.deepEqual(ld("GEM Commander Box - Preto / Azul").brand, { "@type": "Brand", name: "GEM Acessórios" });
  assert.equal(ld("Toploader 35pt").brand, undefined);
});

test("feed: acessório vai na categoria de acessórios; carta e selado continuam na deles", async () => {
  const categorias = Object.fromEntries((await buildFeed()).map((i) => [i.id, i.googleCategory]));
  const acessorios = ["central-shield", "gem-box", "sem-fabricante"];
  for (const [id, categoria] of Object.entries(categorias)) {
    // 6853 e 6997 na lista de categorias do Google.
    assert.equal(categoria, acessorios.includes(id)
      ? "Toys & Games > Games > Card Game Accessories"
      : "Arts & Entertainment > Hobbies & Creative Arts > Collectibles > Collectible Trading Cards", id);
  }
});
