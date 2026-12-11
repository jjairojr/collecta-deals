import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { searchCatalog } = await import("../lib/search.ts");
const { findSet, setLabel, setPath, setsOf } = await import("../lib/sets.ts");

const card = (game, set, name, number) => ({
  kind: "single", slug: `${game}-${set}-${number}`.toLowerCase(), game, gameLabel: "", set, name, number,
  variant: "", condition: "NM", language: "", price: 10,
});
const SINGLES = [
  card("riftbound", "VEN", "Jinx - Rebel", "030/221"),
  card("riftbound", "VEN", "Vi - Hotheaded", "031/221"),
  card("riftbound", "UNL", "Gold Token", "T01"),
  card("riftbound", "SFD", "Irelia", "010/221"),
  card("pokemon", "CZGG", "Mewtwo VSTAR", "GG44/GG70"),
  card("pokemon", "CRZ", "Charizard VMAX", "20/159"),
  card("pokemon", "LORTG", "Pikachu", "TG05/TG30"),
];
const CATALOG = { singles: SINGLES, sealed: [], accessories: [], soldOut: { singles: [], sealed: [], accessories: [] } };
const sets = (term) => searchCatalog(CATALOG, term).singles.map((s) => s.set).sort();

test("a busca acha as cartas pelo nome da coleção", () => {
  assert.deepEqual(sets("vendetta"), ["VEN", "VEN"]);
  assert.deepEqual(sets("unleashed"), ["UNL"]);
  assert.deepEqual(sets("crown zenith"), ["CRZ", "CZGG"]);
  assert.deepEqual(sets("lost origin"), ["LORTG"]);
  assert.deepEqual(sets("jinx vendetta"), ["VEN"]);
});

test("a sigla sozinha continua achando", () => {
  assert.deepEqual(sets("ven"), ["VEN", "VEN"]);
  assert.deepEqual(sets("czgg"), ["CZGG"]);
});

test("o nome entra no texto e o endereço da coleção continua só com a sigla", () => {
  const SETS = [
    ["riftbound", "VEN", "VEN Vendetta", "ven"],
    ["riftbound", "UNL", "UNL Unleashed", "unl"],
    ["pokemon", "CZGG", "CZGG Crown Zenith Galarian Gallery", "czgg"],
    ["pokemon", "LORTG", "LORTG Lost Origin Trainer Gallery", "lortg"],
  ];
  for (const [game, code, label, slug] of SETS) {
    assert.equal(setLabel(game, code), label);
    assert.equal(setPath(game, code), `/singles/${game}/colecao/${slug}`);
    assert.equal(findSet(SINGLES, game, slug)?.label, label);
    assert.ok(setsOf(SINGLES, game).some((s) => s.slug === slug));
  }
});
