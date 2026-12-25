import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const guia = await import("../lib/sealed-guide.ts");
const { collectionOf, collectionBySlug, collectionPath, contentsOf, hasCollectionPage, liveCollections } = guia;

// G1173: os 3 itens da Radiance com o nome que o catálogo da loja entrega hoje, sem idioma.
const item = (name, slug, language) => ({ game: "riftbound", kind: "sealed", name, slug, language, price: 1000 });
const BOOSTER = item("Booster Riftbound Radiance", "riftbound-booster-riftbound-radiance");
const BOX = item("Booster Box Radiance", "riftbound-booster-box-radiance");
const CASE = item("Case Radiance", "riftbound-case-radiance");
const VENDETTA_BOX = item("Caixa de Booster Vendetta EN", "riftbound-caixa-de-booster-vendetta-en", "Inglês");
const VENDETTA_BOOSTER = item("Booster Riftbound Vendetta", "riftbound-booster-riftbound-vendetta", "Inglês");

// Vagas do pacote no site oficial (playriftbound.com, "The Radiance Overview"): 14 cartas.
const VAGAS = "7 comuns, 3 incomuns, 1 foil de qualquer raridade, 1 rara ou épica, 1 rara ou melhor e 1 ficha ou runa.";

test("G1173.1: booster, caixa e case caem na coleção Radiance, que abre /selado/riftbound/radiance", () => {
  for (const s of [BOOSTER, BOX, CASE]) assert.equal(collectionOf(s)?.slug, "radiance", s.name);
  const c = collectionBySlug("riftbound", "radiance");
  assert.ok(c, "a página da coleção existe");
  assert.equal(collectionPath(c), "/selado/riftbound/radiance");
  assert.equal(hasCollectionPage(c, 3), true);
  assert.equal(c.released, "2026-10-23");
  const vivas = liveCollections([BOOSTER, BOX, CASE, VENDETTA_BOX, VENDETTA_BOOSTER]);
  assert.deepEqual(Object.fromEntries(vivas.map((v) => [v.collection.slug, v.items.map((p) => p.slug).sort()])), {
    vendetta: ["riftbound-booster-riftbound-vendetta", "riftbound-caixa-de-booster-vendetta-en"],
    radiance: ["riftbound-booster-box-radiance", "riftbound-booster-riftbound-radiance", "riftbound-case-radiance"],
  });
});

test("G1173.2: booster e caixa dizem o que vem com as vagas oficiais; o case fica sem texto", () => {
  assert.equal(contentsOf(BOOSTER), `1 pacote com 14 cartas: ${VAGAS}`);
  assert.equal(contentsOf(BOX), `24 pacotes de booster com 14 cartas cada: ${VAGAS}`);
  assert.equal(contentsOf(CASE), undefined);
  // O texto da loja americana saiu: só a vaga de qualquer raridade é foil, e a última é ficha ou runa.
  for (const s of [BOOSTER, BOX]) {
    assert.doesNotMatch(contentsOf(s), /2 foil|raras ou melhores|1 ficha\.$/, s.name);
    const soma = [...contentsOf(s).split(":")[1].matchAll(/(\d+) /g)].reduce((t, m) => t + Number(m[1]), 0);
    assert.equal(soma, 14, s.name);
  }
});

test("G1173.3: o texto da Radiance não fala de idioma e só traz fatos com fonte oficial", () => {
  const c = collectionBySlug("riftbound", "radiance");
  const textos = [c.summary, contentsOf(BOOSTER), contentsOf(BOX)];
  for (const t of textos) {
    assert.doesNotMatch(t, /ingl[eê]s|franc[eê]s|chin[eê]s|portugu[eê]s|japon[eê]s|idioma|english/i, t);
  }
  assert.match(c.summary, /^Quinta coleção do Riftbound/);
  assert.match(c.summary, /23 de outubro de 2026/);
  assert.match(c.summary, /mais de 180 cartas, mais de 60 delas Showcase/);
  assert.match(c.summary, /9 Lendas novas/);
  assert.match(c.summary, /Deploy, Show Off e Disarm/);
  // Número de fã (167) e chance da Ultimate Rare ficam fora.
  assert.doesNotMatch(c.summary, /167|0,025|Ultimate/);
});

test("G1173.4: a Vendetta e o resto do Riftbound não mudam", () => {
  assert.equal(collectionOf(VENDETTA_BOX)?.slug, "vendetta");
  assert.equal(contentsOf(VENDETTA_BOX), "24 pacotes de booster de 14 cartas cada.");
  assert.equal(collectionOf(VENDETTA_BOOSTER)?.slug, "vendetta");
  assert.equal(contentsOf(VENDETTA_BOOSTER), undefined);
  const outro = item("Booster Riftbound Origins", "riftbound-booster-riftbound-origins");
  assert.equal(collectionOf(outro), undefined);
  assert.equal(contentsOf(outro), undefined);
});
