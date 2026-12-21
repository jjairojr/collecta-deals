import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 280 (G849): "cartinha" sem jogo mostra Pokémon antes de One Piece. Catálogo do site
// de 11/12/2026 (o mesmo da busca.test.mjs). lote-280-antes.json guarda o resultado dos 42
// termos do QA no OK NO AR do #383, refeito no código da main 83a05312 (com o #372), antes deste lote.
const { searchCatalog } = await import("../lib/search.ts");

const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
const ANTES = JSON.parse(readFileSync(new URL("./lote-280-antes.json", import.meta.url), "utf8"));
const CATALOG = {
  singles: raw.singles.map((s) => ({ kind: "single", set: "", language: "", ...s })),
  sealed: raw.sealed.map((s) => ({ kind: "sealed", set: "", ...s })),
  accessories: raw.accessories.map((s) => ({ kind: "accessory", game: "acessorios", set: "", ...s })),
  soldOut: { singles: [], sealed: [], accessories: [] },
};

const find = (term) => searchCatalog(CATALOG, term);
const id = (p) => `${p.game}|${p.name}|${p.number ?? ""}|${p.variant ?? ""}`;
const snap = (r) => ({
  order: r.order,
  corrected: r.corrected ?? null,
  total: r.total,
  sealed: r.sealed.map(id),
  singles: r.singles.map(id),
  accessories: r.accessories.map(id),
  parts: r.parts,
});
const gameOf = (key) => key.split("|")[0];
const ofGame = (list, game) => list.filter((k) => gameOf(k) === game);

test("cartinha e cartinhas: todas as cartas Pokémon antes das outras", () => {
  for (const termo of ["cartinha", "cartinhas", "Cartinha", "CARTINHAS", " cartinha "]) {
    const r = find(termo);
    const games = r.singles.map((s) => s.game);
    const firstOther = games.findIndex((g) => g !== "pokemon");
    assert.ok(firstOther > 0, termo);
    assert.ok(games.slice(firstOther).every((g) => g !== "pokemon"), termo);
    // As 24 primeiras (a 1ª página) são Pokémon.
    assert.ok(games.slice(0, 24).every((g) => g === "pokemon"), termo);
  }
});

test("cartinha: as mesmas cartas de antes, e dentro de cada jogo a mesma ordem", () => {
  for (const termo of ["cartinha", "cartinhas"]) {
    const antes = ANTES[termo];
    const agora = snap(find(termo));
    assert.deepEqual([...agora.singles].sort(), [...antes.singles].sort(), termo);
    for (const game of ["pokemon", "onepiece", "riftbound"]) {
      assert.deepEqual(ofGame(agora.singles, game), ofGame(antes.singles, game), `${termo} ${game}`);
    }
    // Pokémon primeiro; os outros jogos ficam na ordem em que já vinham.
    const outros = (list) => list.filter((k) => gameOf(k) !== "pokemon");
    assert.deepEqual(outros(agora.singles), outros(antes.singles), termo);
    assert.deepEqual({ ...agora, singles: [] }, { ...antes, singles: [] }, termo);
  }
});

test("termo com jogo segue o jogo escrito", () => {
  const op = find("cartinha one piece").singles;
  assert.ok(op.length > 0);
  assert.ok(op.every((s) => s.game === "onepiece"));
  assert.deepEqual(op.map(id), find("carta one piece").singles.map(id));
  const pk = find("cartinha pokemon").singles;
  assert.ok(pk.length > 0);
  assert.ok(pk.every((s) => s.game === "pokemon"));
  assert.deepEqual(pk.map(id), find("cartas pokemon").singles.map(id));
  // "cartinha luffy" tem nome de carta: a ordem é a da nota, como antes.
  assert.deepEqual(find("cartinha luffy").singles.map(id), find("carta luffy").singles.map(id));
});

test("os outros 40 termos do QA no #383, mais carta e cartas, ficam iguais, na mesma ordem", () => {
  // O pedido é só para "cartinha": "carta" e "cartas" não mudam de ordem.
  const termos = Object.keys(ANTES).filter((t) => t !== "cartinha" && t !== "cartinhas");
  assert.equal(termos.length, 42);
  assert.ok(termos.includes("carta") && termos.includes("cartas"));
  for (const termo of termos) {
    assert.deepEqual(snap(find(termo)), ANTES[termo], termo);
  }
});

test("palavra vazia ao lado não muda nada: \"de cartinha\" é cartinha", () => {
  assert.deepEqual(find("de cartinha").singles.map(id), find("cartinha").singles.map(id));
});
