import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1368 (Designer 27/12, na G1361): os boosters chineses avulsos começam com "(CHN)" e a regra
// SEALED_NICKNAMES só olhava o começo do nome. Eles não apareciam na busca "booster avulso" nem
// na linha "Boosters avulsos" da home. Agora o idioma entre parênteses no começo não conta; a
// caixa segue fora. Nomes do ar em 27/12 (llms-full), preços e slugs inventados.
const { isSingleBooster, searchCatalog } = await import("../lib/search.ts");
const { boostersRow } = await import("../lib/boosters-row.ts");

const selado = (slug, name, reais) => ({
  kind: "sealed", slug, sku: slug, game: "pokemon", gameLabel: "Pokémon", set: "", meta: "", language: "",
  qty: 2, name, price: Math.round(reais * 100), imageURL: `https://fotos.invalid/${slug}.jpg`,
});
const catalogo = (sealed) => ({
  singles: [], sealed, accessories: [], soldOut: { singles: [], sealed: [], accessories: [] },
  redirects: new Map(), games: [], navGames: [], live: false, freeShippingMinBRL: 0, freeShippingBooster: null,
  pixInSite: true, cardInSite: true,
});
const slugs = (list) => list.map((s) => s.slug).sort();

const CHN = [
  selado("chn-gem-2", "(CHN) Booster - Gem Pack Vol.2", 40.9),
  selado("chn-gem-3", "(CHN) Booster - Gem Pack Vol.3", 33.9),
  selado("chn-151", "(CHN) Booster - Collect 151 Gathering", 27.9),
  selado("chn-gem-4", "(CHN) Booster - Gem Pack Vol.4", 13.9),
  selado("chn-gem-7", "(CHN) Booster - Gem Pack Vol.7", 21.9),
  selado("chn-csv95", "(CHN) Booster - CSV9.5 Terastal Gathering", 55.9),
];
const CAIXAS_CHN = [
  selado("box-chn-gem-4", "Booster Box (CHN) - GEM Pack Vol.4", 240),
  selado("box-chn-151", "Booster Box (CHN) Slim - Collect 151 Gathering", 410),
  selado("box-chn-teste", "(CHN) Booster Box - Teste", 500),
];
const OUTROS = [selado("booster-storm", "Booster Storm Emeralda", 22.9), selado("booster-op18", "Booster OP18", 35)];

test("G1368.1 o idioma entre parênteses no começo não tira o booster avulso; a caixa segue fora", () => {
  for (const { name } of CHN) {
    assert.equal(isSingleBooster(name), true, name);
  }
  for (const name of ["(JP) Booster Teste", "(EN) Blister Unitário - Teste", "(PT-BR) Booster Teste", "(CHN)Booster Teste"]) {
    assert.equal(isSingleBooster(name), true, name);
  }
  for (const name of [
    ...CAIXAS_CHN.map((s) => s.name),
    "(CHN) Booster Display Teste",
    "(CHN) Booster Case Teste",
    "(CHN) Caixa de Booster - Teste",
    "Combo de Pacotes de Booster (CHN) - Teste",
  ]) {
    assert.equal(isSingleBooster(name), false, name);
  }
});

test("G1368.2 a busca acha os 6 chineses em booster avulso, pacotinho e pacote, sem as caixas", () => {
  const cat = catalogo([...CAIXAS_CHN, ...CHN, ...OUTROS]);
  const todos = slugs([...CHN, ...OUTROS]);
  for (const termo of ["booster avulso", "pacotinho", "pacote", "envelope"]) {
    assert.deepEqual(slugs(searchCatalog(cat, termo).sealed), todos, termo);
  }
  assert.deepEqual(slugs(searchCatalog(cat, "booster avulso chines").sealed), slugs(CHN));
  assert.deepEqual(slugs(searchCatalog(cat, "pacotinho gem pack").sealed), ["chn-gem-2", "chn-gem-3", "chn-gem-4", "chn-gem-7"]);
});

test("G1368.3 a linha da home leva o chinês pelo preço, como os outros", () => {
  const row = boostersRow([...CAIXAS_CHN, ...OUTROS, ...CHN], "2026-12-27T10:00").map((s) => s.slug);
  assert.deepEqual(row, ["chn-gem-4", "chn-gem-7", "booster-storm", "chn-151"]);
});
