import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { shelfBySlug, liveShelves } = await import("../lib/sealed-guide.ts");

// Nome e idioma como o catálogo entrega (a etiqueta da Liga já virou idioma).
const item = (name, language, game = "pokemon") => ({ game, name, language, price: 1000 });

const JAPONESES = [
  item("Box Coleção - Pokémon Center Tohoku", "Japonês"),
  item("Storm Emeralda Booster Box", "Japonês"),
  item("Booster coleção de 30 Anos Japonês"),
  item("Booster Box Coleção 30 Anos Japonesa"),
  item("Mega Dream BB"),
];
const INGLESES = [
  item("Coleção Treinador Avançado - Escarlate e Violeta 8.5 - Evoluções Prismáticas", "Inglês"),
  item("Elite Trainer Box Pitch Black", "Inglês"),
];
const CHINESES = [item("(CHN) Caixa de Booster - Gem Pack Vol.2"), item("(CHN) Caixa de Booster - CSV9.5 Terastal Gathering")];
const OUTROS = [
  item("Caixa de Booster - Megaevolução 6 - Reinado Delta", "Português"),
  item("Box Coleção Mega Forças - Mega Darkrai", "Português"),
  item("Booster Box One Piece OP18 The Dominance of God", undefined, "onepiece"),
  item("Deck Inicial - ST-36", "Inglês", "onepiece"),
  item("Meat Luffy Shonen Jump Promo", "Japonês", "onepiece"),
];
const TODOS = [...JAPONESES, ...INGLESES, ...CHINESES, ...OUTROS];

const naPrateleira = (slug) => liveShelves(TODOS, "pokemon").find((s) => s.shelf.slug === slug)?.items;

test("japonês: entra quem tem a etiqueta e quem só diz no nome", () => {
  assert.deepEqual(naPrateleira("japones"), JAPONESES);
});

test("inglês: só os Pokémon em inglês", () => {
  assert.equal(shelfBySlug("pokemon", "ingles").short, "Inglês");
  assert.deepEqual(naPrateleira("ingles"), INGLESES);
});

test("chinês continua igual", () => {
  assert.deepEqual(naPrateleira("chines"), CHINESES);
});

test("nenhum produto em duas prateleiras de idioma", () => {
  for (const s of TODOS) {
    const em = ["japones", "ingles", "chines"].filter((slug) => naPrateleira(slug).includes(s));
    assert.ok(em.length <= 1, `${s.name}: ${em}`);
  }
});

test("idioma da etiqueta vence a palavra no nome", () => {
  const s = item("Caixa - versão da coleção japonesa", "Português");
  assert.equal(shelfBySlug("pokemon", "japones").test(s), false);
});

test("chineses disponíveis: sai quem tem data de envio, e volta quando a data sai", () => {
  const shelf = shelfBySlug("pokemon", "chines-disponiveis");
  const preVenda = { ...item("(CHN) Caixa de Booster - GEM Pack Vol.9"), shipsFrom: "2026-11-30" };
  assert.deepEqual([...TODOS, preVenda].filter((s) => s.game === shelf.game && shelf.test(s)), CHINESES);
  assert.equal(shelf.test({ ...preVenda, shipsFrom: undefined }), true);
  // A prateleira completa continua com a pré-venda.
  assert.equal(shelfBySlug("pokemon", "chines").test(preVenda), true);
});

test("página de anúncio fica fora dos links, do sitemap e do llms.txt, e não cita o Vol.7", () => {
  assert.equal(naPrateleira("chines-disponiveis"), undefined);
  const { test: _t, ...texto } = shelfBySlug("pokemon", "chines-disponiveis");
  assert.match(JSON.stringify(texto), /todas foil/);
  assert.doesNotMatch(JSON.stringify(texto), /hologr|vol\.? ?7|pronta entrega|\bdias?\b|prazo/i);
});

// Regra do Jairo de 22/11/2026: foil, e não holográfico, nas cartas do Gem Pack.
test("textos do Gem Pack dizem foil", async () => {
  const { SEALED_COLLECTIONS, SEALED_SHELVES } = await import("../lib/sealed-guide.ts");
  const { guideBySlug } = await import("../lib/guides.ts");
  const gemPack = SEALED_COLLECTIONS.find((c) => c.match.test("GEM Pack Vol.2"));
  for (const [onde, texto] of [
    ["coleção", JSON.stringify(gemPack)],
    ["prateleiras", JSON.stringify(SEALED_SHELVES)],
    ["guia", JSON.stringify(guideBySlug("gem-pack-pokemon-chines"))],
  ]) {
    assert.match(texto, /\bfoil\b/, onde);
    assert.doesNotMatch(texto, /hologr/i, onde);
  }
});
