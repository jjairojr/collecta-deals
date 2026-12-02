import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { collectionOf, collectionBySlug, collectionItems, liveCollections, hasCollectionPage, SEALED_COLLECTIONS } =
  await import("../lib/sealed-guide.ts");
const { guideBySlug } = await import("../lib/guides.ts");

// Nome e idioma como o catálogo entrega (a etiqueta da Liga já virou idioma).
const item = (name, language) => ({ game: "pokemon", kind: "sealed", name, language, price: 1000 });

const JAPONESAS = [
  item("Box Coleção - Pokémon Center Fukuoka", "Japonês"),
  item("Box Coleção - Pokémon Center Hiroshima", "Japonês"),
  item("Box Coleção - Pokémon Center Tohoku", "Japonês"),
];
const INGLESAS = [
  item("Coleção Treinador Avançado - Megaevolução 2 - Fogo Fantasmagórico - Pokémon Center", "Inglês"),
  item("Coleção Treinador Avançado - Megaevolução 2.5 - Heróis Excelsos - Pokémon Center", "Inglês"),
  item("Coleção Treinador Avançado - Celebração de 30 Anos - Pokémon Center", "Inglês"),
];
const CELEBRACAO_PT = [
  item("Caixa - Celebração de 30 Anos - Coleção com Pôster", "Português"),
  item("Box Coleção Premium - Celebração de 30 Anos - Ditto", "Português"),
];
const TODOS = [...JAPONESAS, ...INGLESAS, ...CELEBRACAO_PT];

test("Pokémon Center Japão: só as japonesas", () => {
  const pcJapao = collectionBySlug("pokemon", "pokemon-center-japao");
  assert.deepEqual(collectionItems(pcJapao, TODOS), JAPONESAS);
  for (const s of JAPONESAS) assert.equal(collectionOf(s).slug, "pokemon-center-japao");
});

test("ETBs inglesas do Pokémon Center: fora do Japão, com o quadro neutro", () => {
  for (const s of INGLESAS) {
    const c = collectionOf(s);
    assert.equal(c.slug, "pokemon-center-ingles", s.name);
    assert.equal(c.summary, "Versões das lojas Pokémon Center, em inglês.");
    assert.doesNotMatch(JSON.stringify(c), /jap[aã]o|japon|pouc|quantidade|escass|raro|limitad/i);
  }
});

test("quadro neutro não vira página: fora dos links, do sitemap e do endereço", () => {
  assert.equal(collectionBySlug("pokemon", "pokemon-center-ingles"), undefined);
  assert.ok(!liveCollections(TODOS).some(({ collection }) => collection.slug === "pokemon-center-ingles"));
  const neutro = SEALED_COLLECTIONS.find((c) => c.slug === "pokemon-center-ingles");
  assert.equal(hasCollectionPage(neutro, 3), false);
  // A japonesa continua com página.
  assert.ok(liveCollections(TODOS).some(({ collection }) => collection.slug === "pokemon-center-japao"));
});

test("Celebração de 30 Anos continua com a ETB inglesa do Pokémon Center na página", () => {
  const c = collectionBySlug("pokemon", "celebracao-30-anos");
  assert.deepEqual(collectionItems(c, TODOS), [INGLESAS[2], ...CELEBRACAO_PT]);
});

test("guia do Pokémon Center mostra só as japonesas", () => {
  const guia = guideBySlug("box-pokemon-center-japao");
  assert.deepEqual(TODOS.filter(guia.shelf.test), JAPONESAS);
});

test("coleções sem idioma continuam pelo nome", () => {
  assert.equal(collectionOf(item("Caixa de Booster - Megaevolução 6 - Reinado Delta", "Português")).slug, "reinado-delta");
  assert.equal(collectionOf(item("Caixa de Booster - Megaevolução 6 - Reinado Delta")).slug, "reinado-delta");
});
