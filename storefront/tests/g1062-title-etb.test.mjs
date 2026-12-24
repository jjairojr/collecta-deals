import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1062 (design.md, "Título da lista /selado/pokemon/elite-trainer-box"): o title diz
// "Elite Trainer Box" por extenso e "(ETB)" uma vez, logo depois, como o h1. O h1 e a descrição
// não mudam.
const { shelfBySlug, SEALED_SHELVES } = await import("../lib/sealed-guide.ts");
const pagina = readFileSync(new URL("../app/selado/[slug]/[colecao]/page.tsx", import.meta.url), "utf8");
const conta = (s, re) => (s.match(re) ?? []).length;

test("G1062.1 o title da lista das ETB diz o nome por extenso e a sigla uma vez só", () => {
  const etb = shelfBySlug("pokemon", "elite-trainer-box");
  assert.ok(etb);
  assert.equal(etb.title, "Elite Trainer Box (ETB) Pokémon: Coleção Treinador Avançado");
  assert.equal(conta(etb.title, /Elite Trainer Box \(ETB\)/g), 1);
  assert.equal(conta(etb.title, /\bETB\b/g), 1, "a sigla não abre o title antes do nome");
  assert.ok(etb.title.startsWith(etb.name), "começa igual ao h1");
  assert.ok(etb.title.length <= 60, `${etb.title.length} letras`);
});

test("G1062.2 o h1, a descrição e o caminho da lista ficam como estão", () => {
  const etb = shelfBySlug("pokemon", "elite-trainer-box");
  assert.equal(etb.name, "Elite Trainer Box (ETB) Pokémon");
  assert.deepEqual(etb.count, ["Elite Trainer Box (ETB) Pokémon", "Elite Trainer Boxes (ETB) Pokémon"]);
  assert.match(pagina, /title: found\.shelf\.title,/);
  // As outras listas não repetem sigla e nome por extenso no title.
  for (const s of SEALED_SHELVES) {
    assert.ok(!/^ETB\b.*Elite Trainer Box/.test(s.title), s.slug);
  }
});
