import assert from "node:assert/strict";
import test from "node:test";
import "./hooks.mjs";

// G1453: o idioma conhecido do selado entra no título do feed, depois do jogo.
// Nome, H1 e preço não mudam. Sem idioma conhecido, o título fica como hoje.
const raw = (slug, game, gameLabel, name, askBRL = 500) => ({
  sku: slug, slug, game, gameLabel, kind: "sealed", number: "", name, set: "SEALED",
  qty: 2, imageURL: `https://exemplo.test/${slug}.jpg`, askBRL, askUSD: 0, cardBRL: askBRL * 1.1,
});
const items = [
  // Inglês pela lista da loja (lib/sealed-language.ts), sem etiqueta no nome.
  raw("onepiece-booster-box-one-piece-op18-the-dominance-of-god", "onepiece", "One Piece", "Booster Box One Piece OP18 - The Dominance of God", 900),
  raw("riftbound-booster-box-radiance", "riftbound", "Riftbound", "Booster Box Radiance", 800),
  // Japonês e Português pela etiqueta do nome.
  raw("pokemon-storm-emeralda-qa", "pokemon", "Pokémon", "(JAP) Caixa de Booster - Storm Emeralda QA", 700),
  raw("pokemon-blister-qa", "pokemon", "Pokémon", "(PT-BR) Blister Triplo Inventado QA", 60),
  // O nome já diz o idioma: não repete.
  raw("pokemon-30-anos-japonesa-qa", "pokemon", "Pokémon", "(JAP) Caixa de Booster - Coleção 30 Anos Japonesa QA", 1200),
  raw("pokemon-etb-ingles-qa", "pokemon", "Pokémon", "(ING) Elite Trainer Box Inventada QA Inglês", 400),
  // Sem idioma conhecido: fica como hoje.
  raw("pokemon-chn-qa", "pokemon", "Pokémon", "(CHN) Gem Badge QA", 90),
  raw("pokemon-sem-idioma-qa", "pokemon", "Pokémon", "Mega Dream BB QA", 300),
];
process.env.STOREFRONT_API = "https://api.exemplo.test";
globalThis.fetch = async () =>
  new Response(JSON.stringify({ fxRate: 5, count: items.length, soldOut: [], kits: [], freeShippingMinBRL: 0, items }), {
    headers: { "content-type": "application/json" },
  });

const { buildFeed, feedTitleLanguage } = await import("../lib/feed.ts");
const { loadCatalog } = await import("../lib/catalog.ts");
const google = await import("../app/feed/google.xml/route.ts");

const feed = await buildFeed();
// O id do feed vira hash quando o endereço é longo: o item se acha pelo link.
const byId = Object.fromEntries(feed.map((i) => [i.link.split("/selado/")[1], i]));

test("G1453: o idioma conhecido vai no título do feed, depois do jogo", () => {
  assert.match(byId["onepiece-booster-box-one-piece-op18-the-dominance-of-god"].title, / — Caixa de Booster One Piece em Inglês lacrado$/);
  assert.match(byId["riftbound-booster-box-radiance"].title, / — Caixa de Booster Riftbound em Inglês lacrado$/);
  assert.match(byId["pokemon-storm-emeralda-qa"].title, / — Caixa de Booster Pokémon em Japonês lacrado$/);
  assert.match(byId["pokemon-blister-qa"].title, / — Pokémon em Português lacrado$/);
});

test("G1453: o nome que já diz o idioma não ganha o idioma de novo", () => {
  for (const id of ["pokemon-30-anos-japonesa-qa", "pokemon-etb-ingles-qa"]) {
    assert.doesNotMatch(byId[id].title, / em (Japonês|Inglês) lacrado$/, id);
    assert.match(byId[id].title, / lacrado$/, id);
  }
});

test("G1453: sem idioma conhecido, o título fica como hoje", () => {
  assert.match(byId["pokemon-sem-idioma-qa"].title, /^Mega Dream BB QA (\(10 pacotes\) )?— Pokémon lacrado$/);
  assert.match(byId["pokemon-chn-qa"].title, / — Pokémon lacrado$/);
  assert.doesNotMatch(byId["pokemon-chn-qa"].title, / em /);
});

test("G1453: nome, H1, descrição e preço não mudam", async () => {
  const { sealed } = await loadCatalog();
  const op18 = sealed.find((s) => s.slug === "onepiece-booster-box-one-piece-op18-the-dominance-of-god");
  assert.equal(op18.name, "Booster Box One Piece OP18 - The Dominance of God");
  assert.doesNotMatch(op18.headline ?? op18.name, /Inglês/);
  const item = byId[op18.slug];
  assert.equal(item.price, "900.00 BRL");
  assert.ok(item.description.startsWith(`Comprar ${op18.name} lacrado na Collecta: Booster Box de One Piece em Inglês, com lacre original.`), item.description);
});

test("G1453: o feed do Google leva o título novo", async () => {
  const xml = await (await google.GET()).text();
  assert.match(xml, /<title>[^<]*— Caixa de Booster Riftbound em Inglês lacrado<\/title>/);
});

test("G1453: feedTitleLanguage", () => {
  assert.equal(feedTitleLanguage("Booster Box Radiance (24 pacotes)", "Inglês"), " em Inglês");
  assert.equal(feedTitleLanguage("Booster Box Radiance (24 pacotes)", undefined), "");
  assert.equal(feedTitleLanguage("Booster Box Radiance (24 pacotes)", ""), "");
  for (const nome of ["ETB Evoluções Prismáticas Inglês (9 pacotes)", "Booster Pokémon 30 Anos Japonês avulso (M6a)", "Booster Box Coleção 30 Anos Japonesa (20 pacotes)", "(CHN) Gem Badge Vol. 2", "Booster 30 JP", "Box Português"]) {
    assert.equal(feedTitleLanguage(nome, "Japonês"), "", nome);
  }
  // "EN" só conta como palavra inteira: "Ken" e "Pen" não são idioma.
  assert.equal(feedTitleLanguage("Deck Ken Pen", "Inglês"), " em Inglês");
});
