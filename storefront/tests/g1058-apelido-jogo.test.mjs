import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1058 (E448): "one peace" acha One Piece e "rufy" acha Luffy, como "one piece" e "luffy".
// "rift bound" acha Riftbound. "peace" sozinho continua achando só o produto que tem a palavra.
const { searchCatalog } = await import("../lib/search.ts");
const { withAliases } = await import("../lib/search-terms.ts");

const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
const CATALOG = {
  singles: raw.singles.map((s) => ({ kind: "single", set: "", language: "", ...s })),
  sealed: raw.sealed.map((s) => ({ kind: "sealed", set: "", ...s })),
  accessories: raw.accessories.map((s) => ({ kind: "accessory", game: "acessorios", set: "", ...s })),
  soldOut: { singles: [], sealed: [], accessories: [] },
};
const find = (term) => searchCatalog(CATALOG, term);
const all = (r) => [...r.sealed, ...r.singles, ...r.accessories];
const ids = (r) => all(r).map((p) => p.slug ?? p.name).join(",");

test("G1058.1: one peace acha o mesmo que one piece", () => {
  const certo = find("one piece");
  assert.ok(certo.total > 5);
  for (const t of ["one peace", "One Peace", "ONE PEACE", "onepeace"]) {
    const r = find(t);
    assert.equal(r.total, certo.total, t);
    assert.equal(ids(r), ids(certo), t);
    assert.ok(all(r).every((p) => p.game === "onepiece"), t);
  }
});

test("G1058.2: one peace junto de outra palavra também acha", () => {
  for (const [t, certo] of [["booster one peace", "booster one piece"], ["one peace op18", "one piece op18"]]) {
    assert.ok(find(certo).total > 0, certo);
    assert.equal(ids(find(t)), ids(find(certo)), t);
  }
});

test("G1058.3: peace sozinho continua achando só o produto com a palavra", () => {
  const r = find("peace");
  assert.deepEqual(all(r).map((p) => p.name), ["Vi - Peacekeeper (Alternate Art)"]);
  assert.equal(r.corrected, undefined);
});

test("G1058.4: rufy, ruffy e rufi acham o mesmo que luffy, sem aviso de correção", () => {
  const certo = find("luffy");
  assert.ok(certo.total > 3);
  for (const t of ["rufy", "Rufy", "ruffy", "rufi"]) {
    const r = find(t);
    assert.equal(ids(r), ids(certo), t);
    assert.equal(r.corrected, undefined, t);
  }
});

test("G1058.5: o apelido só troca a palavra inteira", () => {
  assert.equal(withAliases("one peace"), "one piece");
  assert.equal(withAliases("rufy"), "luffy");
  assert.equal(withAliases("ruffy"), "luffy");
  for (const t of ["peace", "peacekeeper", "one peacekeeper", "one piece", "luffy", "rufyo", "truffi"]) {
    assert.equal(withAliases(t), undefined, t);
  }
});

test("G1058.6: rift bound acha o mesmo que riftbound, sem aviso de correção", () => {
  const certo = find("riftbound");
  assert.ok(certo.total > 3);
  for (const t of ["rift bound", "Rift Bound", "RIFT BOUND", "rift  bound"]) {
    const r = find(t);
    assert.equal(ids(r), ids(certo), t);
    assert.equal(r.corrected, undefined, t);
  }
  assert.ok(find("booster riftbound").total > 0);
  assert.equal(ids(find("booster rift bound")), ids(find("booster riftbound")));
  assert.equal(withAliases("rift bound"), "riftbound");
  assert.equal(withAliases("rift bound x rift bound"), "riftbound x riftbound");
  for (const t of ["rift", "bound", "rift boundary", "drift bound", "riftbound"]) {
    assert.equal(withAliases(t), undefined, t);
  }
});
