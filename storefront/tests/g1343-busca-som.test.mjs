import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1343: os mutantes vivos da #700 (ACEITE-700, M13 e M17 a M20). Só teste: a busca não muda.
// O catálogo de busca.test.mjs (o site em 11/12), mais cartas inventadas no formato do real.
const { searchCatalog } = await import("../lib/search.ts");
const { sound, withAliases } = await import("../lib/search-terms.ts");

const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
let n = 0;
const card = (game, name, number, set, extra = {}) => ({
  kind: "single",
  slug: `g1343-${++n}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
  game,
  name,
  set,
  number,
  condition: "NM",
  language: "",
  ...extra,
});

const mewtwo = card("pokemon", "Mewtwo V", "030", "S10B", { grade: "PSA 10", language: "JP" });
const gold = card("pokemon", "Mew ex", "232/091", "Paldean Fates", { variant: "Gold" });
// Esgotada com "Dourada" no nome: o termo como foi digitado acha só ela.
const lugiaDourada = card("pokemon", "Lugia Dourada", "186/195", "Silver Tempest");

const catalogOf = (extra, soldOut = []) => ({
  singles: [...raw.singles.map((s) => ({ kind: "single", set: "", language: "", ...s })), ...extra],
  sealed: raw.sealed.map((s) => ({ kind: "sealed", set: "", ...s })),
  accessories: raw.accessories.map((s) => ({ kind: "accessory", game: "acessorios", set: "", ...s })),
  soldOut: { singles: soldOut, sealed: [], accessories: [] },
});
const CATALOG = catalogOf([mewtwo, gold]);
const find = (term) => searchCatalog(CATALOG, term);
const all = (r) => [...r.sealed, ...r.singles, ...r.accessories];
const slugs = (r) => all(r).map((p) => p.slug).sort();
const named = (r, re) => r.total > 0 && all(r).every((p) => re.test(p.name));

/* ── (a) a ordem: à venda pelo apelido antes do esgotado do termo ─ */

test('G1343.1 "dourada": o Gold à venda vem antes do esgotado com "Dourada" no nome', () => {
  const catalog = catalogOf([mewtwo, gold], [lugiaDourada]);
  const r = searchCatalog(catalog, "dourada");
  assert.ok(r.singles.some((p) => p.slug === gold.slug));
  assert.deepEqual(slugs(r), slugs(searchCatalog(catalog, "gold")));
  assert.equal(r.soldOut.some((p) => p.slug === lugiaDourada.slug), false);
});

test('G1343.1b sem Gold à venda, "dourada" mostra o esgotado do termo como foi digitado', () => {
  const r = searchCatalog(catalogOf([mewtwo], [lugiaDourada]), "dourada");
  assert.equal(r.total, 0);
  assert.deepEqual(r.soldOut.map((p) => p.slug), [lugiaDourada.slug]);
});

/* ── (b) as 4 regras do som ────────────────────────────────────── */

test('G1343.2 letras repetidas contam uma vez: "xarizzard" acha Charizard', () => {
  assert.equal(sound("xarizzard"), sound("charizard"));
  assert.equal(sound("luffy"), "lufi");
  // 3 letras de diferença: só o som acha.
  const r = find("xarizzard");
  assert.equal(r.corrected, "charizard");
  assert.ok(named(r, /Charizard/));
});

test('G1343.3 o "o" do final soa "u": "pikaxo" acha Pikachu', () => {
  assert.equal(sound("pikaxo"), sound("pikachu"));
  assert.equal(sound("kanto"), "kantu");
  // Só no final: o "o" do meio fica.
  assert.equal(sound("pokemon"), "pokemon");
  const r = find("pikaxo");
  assert.equal(r.corrected, "pikachu");
  assert.ok(named(r, /Pikachu/));
});

test('G1343.4 o "w" soa "u": "oxauot" acha Oshawott', () => {
  assert.equal(sound("oxauot"), sound("oshawott"));
  assert.equal(sound("mewtwo"), sound("meutu"));
  // 4 letras de diferença: só o som acha. ("meutu" acha Mewtwo pelo apelido "miutu", a 1 letra.)
  const r = find("oxauot");
  assert.equal(r.corrected, "oshawott");
  assert.ok(named(r, /Oshawott/));
});

test('G1343.5 o apelido vale com acento e maiúscula: "Holográfica", "DOURADA", "SIR", "Mew2"', () => {
  assert.equal(withAliases("Holográfica"), "holo");
  assert.equal(withAliases("DOURADA"), "gold");
  assert.equal(withAliases("SIR"), "special illustration rare");
  assert.equal(withAliases("Mew2"), "mewtwo");
  for (const [typed, same] of [["Holográfica", "holo"], ["DOURADA", "gold"], ["SIR", "sir"], ["Mew2", "mew2"]]) {
    const r = find(typed);
    assert.ok(r.total > 0, typed);
    assert.deepEqual(slugs(r), slugs(find(same)), typed);
  }
});
