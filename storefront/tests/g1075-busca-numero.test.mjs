import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1075: número de carta digitado com zero na frente ("025") é a carta 025, e não o
// "25" de "25th Anniversary" ou de "25 anos". Catálogo inventado, no formato do real.
const { searchCatalog } = await import("../lib/search.ts");

let n = 0;
const card = (game, name, number, set, extra = {}) => ({
  kind: "single",
  slug: `c${++n}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${number.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
  sku: `s${n}`,
  game,
  gameLabel: game === "pokemon" ? "Pokémon" : game === "onepiece" ? "One Piece" : "Riftbound",
  name,
  set,
  number,
  condition: "NM",
  language: "EN",
  price: 1000 + n,
  qty: 1,
  ...extra,
});
const sealed = (name, set) => ({
  kind: "sealed",
  slug: `s${++n}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
  sku: `s${n}`,
  game: "pokemon",
  gameLabel: "Pokémon",
  name,
  set,
  number: "",
  condition: "Lacrado",
  language: "JP",
  price: 5000 + n,
  qty: 3,
});

const golden = [
  card("pokemon", "Pikachu V", "005", "25th Anniversary Golden Box", { grade: "PSA 10", language: "JP" }),
  card("pokemon", "Pikachu V", "005", "25th Anniversary Golden Box", { grade: "PSA 10", language: "JP" }),
];
const flying = card("pokemon", "Flying Pikachu V", "023", "25th Anniversary", { grade: "PSA 9", language: "JP" });
const chopper = card("onepiece", "Tony Tony Chopper", "ST01-006", "25th Anniversary Premium", { grade: "PSA 10", language: "JP" });
const anime = card("onepiece", "Vegapunk", "EB02-056", "EB02"); // EB02 é a "Anime 25th Collection"
const ironLeaves = card("pokemon", "Iron Leaves ex", "025/162", "Temporal Forces", { variant: "Foil" });
const hierophant = card("riftbound", "Esteemed Hierophant", "25", "Origins");
const zoro = card("onepiece", "Roronoa Zoro", "OP01-025", "OP01");
const charizard = card("pokemon", "Charizard ex", "006", "Pokemon 151", { grade: "PSA 10", language: "JP" });
const pikachu30 = card("pokemon", "Pikachu (30th Celebration JP)", "002/103", "30th Celebration (Japanese)", { language: "JP" });
// No catálogo, parte da 30th Celebration vem com o código "30C".
const chandelure = card("pokemon", "Chandelure (#137/128)", "137", "30C", { variant: "Foil", language: "JP" });
const mewtwo = card("pokemon", "Mewtwo V", "030", "S10B", { grade: "PSA 10", language: "JP" });
const booster30 = sealed("Booster Coleção de 30 Anos Japonês", "30th Celebration");
const anos25 = sealed("Pikachu Box 25 Anos", "Celebrations");

const catalogOf = (extra = [], extraSealed = []) => ({
  singles: [...golden, flying, chopper, anime, ironLeaves, hierophant, zoro, charizard, pikachu30, chandelure, mewtwo, ...extra],
  sealed: [booster30, anos25, ...extraSealed],
  accessories: [],
  soldOut: { singles: [], sealed: [], accessories: [] },
});
const catalog = catalogOf();
const slugs = (r) => [...r.sealed, ...r.singles, ...r.accessories].map((p) => p.slug).sort();
const of = (...list) => list.map((p) => p.slug).sort();

test("G1075: \"pikachu 025\" não acha os Pikachu do 25th Anniversary nem a box de 25 anos", () => {
  const r = searchCatalog(catalog, "pikachu 025");
  assert.deepEqual(slugs(r), []);
  assert.equal(r.total, 0);
  // Sem resultado, sugere só o nome.
  assert.deepEqual(r.parts, ["pikachu"]);
});

test("G1075: com a carta 025 em estoque, \"pikachu 025\" acha só ela", () => {
  const pika025 = card("pokemon", "Pikachu", "025/165", "Pokemon 151");
  const r = searchCatalog(catalogOf([pika025]), "pikachu 025");
  assert.deepEqual(slugs(r), of(pika025));
  // Também com mais zeros e com #.
  assert.deepEqual(slugs(searchCatalog(catalogOf([pika025]), "pikachu 0025")), of(pika025));
  assert.deepEqual(slugs(searchCatalog(catalogOf([pika025]), "pikachu #025")), of(pika025));
  // O número no nome conta, mesmo depois de um "25th" ou antes de uma palavra com "th".
  const promo = card("pokemon", "Pikachu 25th Anniversary Promo 025", "", "Promos");
  const thunder = card("pokemon", "Pikachu 025 Thundershock", "", "Promos");
  const celebrations = card("pokemon", "Pikachu 025 Celebrations", "", "Promos");
  assert.deepEqual(slugs(searchCatalog(catalogOf([promo, thunder, celebrations]), "pikachu 025")), of(promo, thunder, celebrations));
});

test("G1075: \"025\" sozinho traz só cartas de número 025, de qualquer jogo", () => {
  assert.deepEqual(slugs(searchCatalog(catalog, "025")), of(ironLeaves, hierophant, zoro));
  assert.deepEqual(slugs(searchCatalog(catalog, "  025 ")), of(ironLeaves, hierophant, zoro));
});

test("G1075: \"030\" acha a carta 030, e não os 30 Anos nem a 30C; \"pikachu 030\" não acha nada", () => {
  assert.deepEqual(slugs(searchCatalog(catalog, "030")), of(mewtwo));
  assert.deepEqual(slugs(searchCatalog(catalog, "mewtwo 030")), of(mewtwo));
  assert.deepEqual(slugs(searchCatalog(catalog, "30c")), of(chandelure));
  assert.deepEqual(slugs(searchCatalog(catalog, "pikachu 030")), []);
});

test("G1075: \"25th\" segue achando o 25th Anniversary e a Anime 25th Collection", () => {
  assert.deepEqual(slugs(searchCatalog(catalog, "25th")), of(...golden, flying, chopper, anime));
  assert.deepEqual(slugs(searchCatalog(catalog, "pikachu 25th")), of(...golden, flying));
  assert.deepEqual(slugs(searchCatalog(catalog, "25 anos")), of(anos25));
});

test("G1075: sem zero na frente nada muda: \"25\", \"pikachu 25\", \"30\" e \"booster 30\"", () => {
  assert.deepEqual(slugs(searchCatalog(catalog, "25")), of(...golden, flying, chopper, anime, ironLeaves, hierophant, zoro, anos25));
  assert.deepEqual(slugs(searchCatalog(catalog, "pikachu 25")), of(...golden, flying, anos25));
  assert.deepEqual(slugs(searchCatalog(catalog, "booster 30")), of(booster30));
  assert.deepEqual(slugs(searchCatalog(catalog, "chandelure 30")), of(chandelure));
  assert.deepEqual(slugs(searchCatalog(catalog, "30 anos")), of(booster30, pikachu30));
  // "100" tem zero, mas não na frente: segue achando os 100 Anos.
  const cem = sealed("Coleção 100 Anos", "Especial");
  assert.deepEqual(slugs(searchCatalog(catalogOf([], [cem]), "100")), of(cem));
});

test("G1075: código e número com zero seguem como hoje: \"op01 025\", \"op01-025\", \"charizard 006\", \"op01-001\"", () => {
  assert.deepEqual(slugs(searchCatalog(catalog, "op01 025")), of(zoro));
  assert.deepEqual(slugs(searchCatalog(catalog, "op01-025")), of(zoro));
  assert.deepEqual(slugs(searchCatalog(catalog, "zoro 025")), of(zoro));
  assert.deepEqual(slugs(searchCatalog(catalog, "charizard 006")), of(charizard));
  assert.deepEqual(slugs(searchCatalog(catalog, "st01-006")), of(chopper));
  assert.deepEqual(slugs(searchCatalog(catalog, "pikachu 005")), of(...golden));
  assert.equal(searchCatalog(catalog, "op01-001").total, 0);
});

test("G1075: número com o total segue como hoje (G999 e G650 ficam para depois)", () => {
  assert.deepEqual(slugs(searchCatalog(catalog, "iron leaves 025/162")), of(ironLeaves));
  assert.deepEqual(slugs(searchCatalog(catalog, "025/162")), of(ironLeaves));
  // "025/165" mostra a carta 25 de outro jogo: é a G999, fica igual neste PR.
  const r = searchCatalog(catalog, "025/165");
  assert.equal(r.total, 0);
  assert.deepEqual(r.byNumber?.singles.map((p) => p.slug), of(hierophant));
});
