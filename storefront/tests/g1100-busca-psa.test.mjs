import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1100: quem busca "carta psa" quer a carta graduada pela PSA. Uma carta crua com
// "PSA" no nome (uma promo de revista) não pode vir antes das slabs. Catálogo
// inventado, no formato do real.
const { searchCatalog } = await import("../lib/search.ts");

let n = 0;
const card = (game, name, number, set, extra = {}) => ({
  kind: "single",
  slug: `c${++n}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
  sku: `s${n}`,
  game,
  gameLabel: game === "pokemon" ? "Pokémon" : "One Piece",
  name,
  set,
  number,
  condition: extra.grade ?? "NM",
  language: "JP",
  price: 1000 + n,
  qty: 1,
  ...extra,
});

// A crua com a sigla no nome vem primeiro no catálogo, como no site: com a mesma nota
// ela ganharia pela ordem.
const promo = card("onepiece", "Dracule Mihawk (2026 PSA Magazine Promo)", "OP14-020-MP", "OP14");
const zoro = card("onepiece", "Roronoa Zoro", "OP01-025", "OP01", { grade: "PSA 10" });
const nami = card("onepiece", "Nami", "OP01-016", "OP01", { grade: "PSA 9" });
const pikachu = card("pokemon", "Pikachu V", "005", "S8a-G", { grade: "PSA 10" });
const mewSlabNamed = card("pokemon", "Mew ex (PSA 10)", "151", "SV2a", { grade: "PSA 10" });
const lugia = card("pokemon", "Lugia V", "186", "S12a", { grade: "BGS 9.5" });
const umbreon = card("pokemon", "Umbreon VMAX", "215", "S8b", { grade: "CGC 10" });
const mihawkSlab = card("onepiece", "Dracule Mihawk", "OP01-070", "OP01", { grade: "PSA 10" });
const raw = card("pokemon", "Charizard ex", "201", "SV3");

const CATALOG = {
  singles: [promo, zoro, nami, pikachu, mewSlabNamed, lugia, umbreon, mihawkSlab, raw],
  sealed: [{ kind: "sealed", slug: "booster-op14", sku: "b14", game: "onepiece", gameLabel: "One Piece", name: "Booster OP14", set: "OP14", number: "", condition: "Lacrado", language: "JP", price: 3000, qty: 5 }],
  accessories: [],
  soldOut: { singles: [], sealed: [], accessories: [] },
};

const names = (term) => searchCatalog(CATALOG, term).singles.map((p) => p.name);
const PSA_SLABS = [zoro, nami, pikachu, mewSlabNamed, mihawkSlab].map((c) => c.name);

test("carta psa: as slabs PSA vêm antes da carta crua com PSA no nome", () => {
  const got = names("carta psa");
  assert.deepEqual(got.slice(0, PSA_SLABS.length).sort(), [...PSA_SLABS].sort());
  assert.equal(got.at(-1), promo.name, "a crua continua achada, só que depois");
  assert.equal(got.length, PSA_SLABS.length + 1);
});

test("psa sozinho e cartas psa: a mesma regra", () => {
  for (const term of ["psa", "PSA", "cartas psa", "cartinha psa"]) {
    const got = names(term);
    assert.notEqual(got[0], promo.name, term);
    assert.ok(PSA_SLABS.includes(got[0]), `${term}: ${got[0]}`);
    assert.ok(got.includes(promo.name), `${term}: a crua sumiu`);
  }
});

test("slab psa: só as slabs PSA", () => {
  assert.deepEqual(names("slab psa").sort(), [...PSA_SLABS].sort());
});

test("psa 10: só as slabs PSA 10, sem a crua", () => {
  const got = names("psa 10");
  assert.deepEqual([...got].sort(), [zoro, pikachu, mewSlabNamed, mihawkSlab].map((c) => c.name).sort());
  assert.deepEqual(names("carta psa 10").sort(), [...got].sort());
  assert.deepEqual(names("psa 9"), [nami.name]);
});

test("bgs e cgc: a slab da empresa certa, sem as outras", () => {
  assert.deepEqual(names("bgs"), [lugia.name]);
  assert.deepEqual(names("carta bgs"), [lugia.name]);
  assert.deepEqual(names("cgc"), [umbreon.name]);
  assert.deepEqual(names("cgc 10"), [umbreon.name]);
});

test("busca pelo nome da promo continua trazendo a promo primeiro", () => {
  assert.equal(names("psa magazine")[0], promo.name);
  assert.deepEqual(names("psa magazine"), [promo.name]);
  assert.equal(names("mihawk magazine promo")[0], promo.name);
  assert.equal(names("op14-020")[0], promo.name);
});

test("mihawk psa: a slab do Mihawk primeiro, a promo logo depois, e mais nada", () => {
  assert.deepEqual(names("mihawk psa"), [mihawkSlab.name, promo.name]);
  assert.deepEqual(names("mihawk"), [promo.name, mihawkSlab.name], "sem a sigla, a ordem de antes");
});

test("buscas sem sigla de nota ficam como antes", () => {
  assert.deepEqual(names("charizard"), [raw.name]);
  assert.deepEqual(names("pikachu"), [pikachu.name]);
  assert.deepEqual(searchCatalog(CATALOG, "op14").sealed.map((p) => p.name), ["Booster OP14"]);
  assert.deepEqual(searchCatalog(CATALOG, "psa").sealed, [], "selado não tem nota");
  assert.deepEqual(searchCatalog(CATALOG, "psa").order, ["single"]);
  assert.equal(names("graduada").length, 7);
  assert.ok(!names("graduada").includes(promo.name));
});

test("a sigla da nota tem peso próprio, acima do nome, só em carta graduada", () => {
  const src = readFileSync(new URL("../lib/search.ts", import.meta.url), "utf8");
  const weight = src.match(/const GRADER = (.+);/);
  assert.ok(weight, "sem o peso GRADER");
  assert.match(weight[1], /NAME \+ \d+/);
  assert.match(src, /item\.kind === "single" && item\.grade \? \[graderOf\(item\.grade\)\] : \[\]/);
});
