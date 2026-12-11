import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { relatedCards } = await import("../lib/related-cards.ts");

// Cartas como o catálogo da loja entregava em 11/12/2026.
const card = (game, name, set, number, variant = "") => ({
  game,
  name,
  set,
  number,
  variant,
  price: 1000,
  slug: [game, name, set, number, variant].join("|"),
});
const p = (...a) => card("pokemon", ...a);
const op = (...a) => card("onepiece", ...a);
const rb = (...a) => card("riftbound", ...a);

const CHARIZARD = p("Charizard ex", "MEW", "199", "Special Illustration Rare");
const CHARIZARD_EN = p("Charizard ex", "MEW", "199", "EN");
const CHARIZARD_OBF = p("Charizard ex", "OBF", "199", "EN");
const PSYDUCK = p("Psyduck", "M2A", "199", "Art Rare JP");
const EEVEE = p("Eevee", "BRSTG", "TG11", "EN");
const CASTFORM = p("Castform", "LORTG", "TG11", "EN");
const BRONZONG = p("Bronzong", "ARTG", "TG11", "EN");
const LATIOS = p("Latios", "SSP", "203", "EN");
const ERIKA = p("Erika's Invitation", "MEW", "203", "Special Illustration Rare");
const TOGEKISS = p("Togekiss", "M2A", "203", "Foil JP");
const SHANKS = op("Shanks (004)", "OP09", "OP09-004");
const SHANKS_AA = op("Shanks (004) (Alternate Art)", "OP09", "OP09-004-AA", "Alternate Art");
const SHANKS_OP06 = op("Shanks", "OP06", "OP06-007");
const NEWGATE = op("Edward.Newgate (002)", "ST15", "ST15-002");
const NEWGATE_PRB = op("Edward.Newgate (002) (Alternate Art)", "PRB2", "ST15-002-AA", "Alternate Art");
const JAYCE = rb("Jayce, Brilliant Inventor", "VEN", "68", "Foil");
const JAYCE_AA = rb("Jayce, Brilliant Inventor (Alternate Art)", "VEN", "68A", "Alternate Art Foil");
const IVERN = rb("Ivern, Nurturer", "UNL", "051/219", "Foil");
const IVERN_AA = rb("Ivern - Nurturer (Alternate Art)", "UNL", "51A", "Alternate Art Foil");

const ALL = [
  CHARIZARD, CHARIZARD_EN, CHARIZARD_OBF, PSYDUCK, EEVEE, CASTFORM, BRONZONG, LATIOS, ERIKA, TOGEKISS,
  SHANKS, SHANKS_AA, SHANKS_OP06, NEWGATE, NEWGATE_PRB, JAYCE, JAYCE_AA, IVERN, IVERN_AA,
];
const of = (c) => relatedCards(c, ALL);

test("Charizard ex 199: só a mesma carta, sem a Psyduck 199", () => {
  assert.deepEqual(of(CHARIZARD).versions, [CHARIZARD_EN]);
});

test("mesmo nome e número em outra coleção vai para o mesmo personagem", () => {
  assert.deepEqual(of(CHARIZARD).sameName, [CHARIZARD_OBF]);
});

test("sem variante, o bloco fica vazio e some", () => {
  for (const c of [PSYDUCK, EEVEE, LATIOS, CASTFORM, TOGEKISS]) {
    assert.deepEqual(of(c).versions, [], c.name);
  }
});

test("One Piece: a arte alternativa é a mesma carta, também reimpressa em outra coleção", () => {
  assert.deepEqual(of(SHANKS).versions, [SHANKS_AA]);
  assert.deepEqual(of(SHANKS_AA).versions, [SHANKS]);
  assert.deepEqual(of(NEWGATE).versions, [NEWGATE_PRB]);
  assert.deepEqual(of(SHANKS).sameName, [SHANKS_OP06]);
});

test("Riftbound: a letra no número é a arte alternativa", () => {
  assert.deepEqual(of(JAYCE).versions, [JAYCE_AA]);
  assert.deepEqual(of(IVERN).versions, [IVERN_AA]);
});

test("nenhuma carta aparece em dois blocos, nem a própria", () => {
  for (const c of ALL) {
    const { versions, sameName, sameSet } = of(c);
    const slugs = [...versions, ...sameName, ...sameSet].map((s) => s.slug);
    assert.equal(new Set(slugs).size, slugs.length, c.name);
    assert.ok(!slugs.includes(c.slug), c.name);
  }
});

test("carta sem número não vira variante de outra sem número", () => {
  const a = p("Pikachu", "P", "", "A");
  const b = p("Pikachu", "P", "", "B");
  const r = relatedCards(a, [a, b]);
  assert.deepEqual(r.versions, []);
  assert.deepEqual(r.sameName, [b]);
});
