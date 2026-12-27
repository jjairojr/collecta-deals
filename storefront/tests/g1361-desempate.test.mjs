import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1361 (CEO 27/12, desempate): com o mesmo preço, o PT-BR vem antes do importado na linha
// "Boosters avulsos". O preço segue mandando. Os 4 primeiros têm nome, slug, preço e idioma do ar
// em 27/12 (llms-full: os (CHN) vêm sem idioma). Os do 2º teste são inventados.
const { boostersRow } = await import("../lib/boosters-row.ts");
const { searchCatalog } = await import("../lib/search.ts");

const HOJE = "2026-12-27T10:00";
const selado = (slug, name, reais, language) => ({
  kind: "sealed", slug, sku: slug, game: "pokemon", gameLabel: "Pokémon", set: "", meta: "", language,
  qty: 2, name, price: Math.round(reais * 100), imageURL: `https://fotos.invalid/${slug}.jpg`,
});
const BLISTER = selado("pokemon-pt-br-blister-unitario-megaevolucao-6-reinado-delta", "Blister Unitário - Megaevolução 6 - Reinado Delta", 13.9, "Português");
const GEM4 = selado("pokemon-chn-booster-gem-pack-vol-4", "(CHN) Booster - Gem Pack Vol.4", 13.9, undefined);
const GEM7 = selado("pokemon-chn-booster-gem-pack-vol-7", "(CHN) Booster - Gem Pack Vol.7", 21.9, undefined);
const STORM = selado("pokemon-booster-storm-emeralda-jap", "Booster Storm Emeralda", 22.9, "Japonês");
const nomes = (list) => list.map((s) => s.name);
const catalogo = (sealed) => ({
  singles: [], sealed, accessories: [], soldOut: { singles: [], sealed: [], accessories: [] },
  redirects: new Map(), games: [], navGames: [], live: false, freeShippingMinBRL: 0, freeShippingBooster: null,
  pixInSite: true, cardInSite: true,
});
const ESPERADO = [BLISTER.name, GEM4.name, GEM7.name, STORM.name];

test("G1361.9 empate de R$ 13,90: o Blister Reinado Delta abre a linha nas duas ordens do catálogo", () => {
  assert.deepEqual(nomes(boostersRow([BLISTER, GEM4, GEM7, STORM], HOJE)), ESPERADO);
  assert.deepEqual(nomes(boostersRow([STORM, GEM7, GEM4, BLISTER], HOJE)), ESPERADO, "catálogo invertido");
  // Os (CHN) seguem na linha e na busca.
  const busca = searchCatalog(catalogo([STORM, GEM7, GEM4, BLISTER]), "booster avulso").sealed.map((s) => s.name);
  for (const s of [GEM4, GEM7]) {
    assert.ok(busca.includes(s.name), s.name);
  }
});

test("G1361.10 o desempate não passa por cima do preço; JP e EN empatados também vêm depois do PT-BR", () => {
  const caro = selado("b-ptbr-caro", "Booster Inventado PT-BR", 30, "Português");
  const en = selado("b-en", "Booster Inventado EN", 30, "Inglês");
  const jp = selado("b-jp", "Booster Inventado JP", 30, "Japonês");
  const row = boostersRow([en, jp, caro, GEM4, STORM], HOJE);
  assert.deepEqual(nomes(row), [GEM4.name, STORM.name, caro.name, en.name]);
  // Entre importados empatados, segue a ordem do catálogo.
  assert.deepEqual(nomes(boostersRow([jp, en, GEM4], HOJE)), [GEM4.name, jp.name, en.name]);
});
