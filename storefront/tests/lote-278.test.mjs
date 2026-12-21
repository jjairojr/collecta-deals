import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 278 (E327, E330): "cartinha" é carta, e não "capinha". "pacotinho", "booster avulso"
// e "envelope" acham o booster vendido sozinho. Catálogo do site de 11/12/2026 (o mesmo da
// busca.test.mjs).
const { searchCatalog } = await import("../lib/search.ts");

const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
const CATALOG = {
  singles: raw.singles.map((s) => ({ kind: "single", set: "", language: "", ...s })),
  sealed: raw.sealed.map((s) => ({ kind: "sealed", set: "", ...s })),
  accessories: raw.accessories.map((s) => ({ kind: "accessory", game: "acessorios", set: "", ...s })),
  soldOut: { singles: [], sealed: [], accessories: [] },
};

const find = (term) => searchCatalog(CATALOG, term);
const names = (list) => list.map((p) => p.name).sort();

const AVULSOS = [
  "Blister Unitário - Megaevolução 6 - Reinado Delta",
  "Booster One Piece OP18 The Dominance of God",
  "Booster coleção de 30 Anos Japonês",
].sort();

test("cartinha e cartinhas trazem as cartas, sem virar capinha", () => {
  const cartas = names(find("carta").singles);
  for (const termo of ["cartinha", "cartinhas", "Cartinha", "cartinhas "]) {
    const r = find(termo);
    assert.equal(r.corrected, undefined, termo);
    assert.deepEqual(names(r.singles), cartas, termo);
    assert.equal(r.accessories.length, 0, termo);
    assert.equal(r.sealed.length, 0, termo);
  }
  const pokemon = find("cartinhas pokemon");
  assert.ok(pokemon.singles.length > 0);
  assert.deepEqual(names(pokemon.singles), names(find("cartas pokemon").singles));
});

test("pacotinho, booster avulso e envelope trazem só o booster vendido sozinho", () => {
  for (const termo of ["pacotinho", "pacotinhos", "booster avulso", "boosters avulsos", "envelope", "envelopes"]) {
    const r = find(termo);
    assert.equal(r.corrected, undefined, termo);
    assert.deepEqual(names(r.sealed), AVULSOS, termo);
    assert.equal(r.singles.length, 0, termo);
    assert.equal(r.accessories.length, 0, termo);
  }
});

test("caixa de booster, booster box, display e case não viram booster avulso", () => {
  const avulso = names(find("booster avulso").sealed);
  for (const nome of avulso) {
    assert.doesNotMatch(nome, /box|caixa|display|case|combo|triplo|quadruplo|quádruplo/i, nome);
  }
});

test("capinha e sleeve continuam trazendo sleeves", () => {
  const sleeves = names(find("sleeve").accessories);
  assert.ok(sleeves.length > 0);
  for (const termo of ["capinha", "capinhas", "capa", "sleeve"]) {
    const r = find(termo);
    assert.deepEqual(names(r.accessories), sleeves, termo);
    assert.equal(r.singles.length, 0, termo);
  }
});

test("os termos que já acertavam continuam iguais", () => {
  assert.equal(find("booster").sealed.length, 16);
  assert.equal(find("booster box").sealed.length, 12);
  assert.equal(find("op18").sealed.length, 4);
  assert.deepEqual(names(find("carta avulsa").singles), names(find("carta").singles));
  // "avulso" também é carta avulsa: "carta avulso" segue achando as cartas.
  assert.deepEqual(names(find("carta avulso").singles), names(find("carta").singles));
  assert.equal(find("pokemom").corrected, "pokemon");
});
