import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1059: "charizarde" acha as mesmas cartas que "charizard", pelo corretor, e não só as "ex".
// O começo de palavra vale com 4 letras ou mais depois do fim da palavra anterior colada.
// Catálogo inventado.
const { searchCatalog } = await import("../lib/search.ts");

let n = 0;
const carta = (name, extra = {}) => ({
  kind: "single", slug: `carta-${++n}`, game: "pokemon", set: "", language: "jp", number: String(n), name, ...extra,
});
const selado = (name) => ({ kind: "sealed", slug: `selado-${++n}`, game: "pokemon", set: "", name });
const catalogo = (singles, sealed = []) => ({
  singles, sealed, accessories: [], soldOut: { singles: [], sealed: [], accessories: [] },
});
const CHARIZARD = [carta("Charizard VSTAR"), carta("Charizard ex"), carta("Charizard ex"), carta("Charizard")];
const CAT = catalogo(CHARIZARD, [selado("Booster Box Mega Evolucao Inventada")]);
const find = (term) => searchCatalog(CAT, term);
const ids = (r) => [...r.sealed, ...r.singles, ...r.accessories].map((p) => p.slug).sort().join(",");

test("G1059.1: charizarde acha as 4 cartas de charizard, com o aviso do corretor", () => {
  const certo = find("charizard");
  assert.equal(certo.total, 4);
  for (const t of ["charizarde", "Charizarde", "charizardv"]) {
    const r = find(t);
    assert.equal(ids(r), ids(certo), t);
    assert.equal(r.corrected, "charizard", t);
  }
});

test("G1059.2: o nome inteiro colado continua exato, sem corretor", () => {
  const ex = find("charizardex");
  assert.equal(ex.total, 2);
  assert.equal(ex.corrected, undefined);
  assert.ok(ex.singles.every((c) => c.name === "Charizard ex"));
  const vstar = find("charizardvstar");
  assert.deepEqual(vstar.singles.map((c) => c.name), ["Charizard VSTAR"]);
  assert.equal(vstar.corrected, undefined);
});

test("G1059.3: começo de palavra com 4 letras ou mais segue valendo", () => {
  // Dentro de uma palavra só.
  assert.equal(ids(find("chari")), ids(find("charizard")));
  assert.equal(find("chari").corrected, undefined);
  // Depois de uma palavra colada, 4 letras contam e 3 não.
  const box = find("megaevol");
  assert.equal(box.sealed.length, 1);
  assert.equal(box.corrected, undefined);
  assert.equal(find("megaevolucao").sealed.length, 1);
  for (const t of ["megaevo", "megaev"]) {
    assert.equal(find(t).sealed.length, 0, t);
  }
  // Na 2ª palavra separada, como hoje.
  assert.equal(find("mega evol").sealed.length, 1);
});

test("G1059.4: o começo colado conta a partir da última palavra que termina dentro do termo", () => {
  const cat = catalogo([carta("Pikachu V Max Inventado")]);
  const nomes = (t) => searchCatalog(cat, t).singles.map((c) => c.name);
  assert.deepEqual(nomes("pikachuvmax"), ["Pikachu V Max Inventado"]);
  // "inv" tem 3 letras depois de "max"; "inve" tem 4.
  assert.deepEqual(nomes("pikachuvmaxinv"), []);
  assert.deepEqual(nomes("pikachuvmaxinve"), ["Pikachu V Max Inventado"]);
});
