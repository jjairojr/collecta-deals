import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 260, G797: a página dos japoneses no Google (título e links de dentro).

const src = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

const { shelfBySlug } = await import("../lib/sealed-guide.ts");

test("G797: o título da página dos japoneses começa por Booster Pokémon japonês", () => {
  const shelf = shelfBySlug("pokemon", "japones");
  assert.ok(shelf, "a prateleira continua no endereço japones");
  assert.match(shelf.title, /^Booster Pokémon japonês/);
  assert.equal(shelf.title, "Booster Pokémon japonês: avulso, booster box e Pokémon Center");
});

test("G797: o endereço continua /selado/pokemon/japones", () => {
  assert.equal(shelfBySlug("pokemon", "japones").slug, "japones");
  assert.equal(shelfBySlug("pokemon", "japones").game, "pokemon");
});

test("G797: a home e /cartinhas-pokemon ligam para /selado/pokemon/japones", () => {
  for (const file of ["app/page.tsx", "app/cartinhas-pokemon/page.tsx"]) {
    const page = src(file);
    assert.equal(page.split('href="/selado/pokemon/japones"').length - 1, 1, `${file}: 1 link`);
    assert.match(page, /href="\/selado\/pokemon\/japones"[^>]*>\s*booster Pokémon japonês\s*<\/Link>/, `${file}: texto do link`);
  }
});
