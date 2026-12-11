import assert from "node:assert/strict";
import test from "node:test";
import "./hooks.mjs";

const { ACCESSORY_CATEGORIES, categoryBySlug, liveCategories } = await import("../lib/accessory-guide.ts");

// Nomes do catálogo no ar em 11/12/2026, um por linha de produto (só a cor muda).
const NOMES = {
  sleeves: [
    "GEM Shield Dual Matte - White",
    "The One Sleeves - Matte: Preto",
    "The One Sleeves - Dual Matte: Roxo",
    "Central Shield - Matte: Roxo",
    "Central Shield - Básico: Transparente",
    "Central Shield - Outer Sleeve: Transparente",
  ],
  "deck-box": [
    "Central Box - Command: Vermelho",
    "GEM Commander Box - Verde / Cinza",
    "GEM Commander Premium Dice Box - Preto / Roxo",
  ],
  "slab-guard": ["Central Graded - Slab Guard Silicone: Vermelho", "Central Graded – Slab Guard Silicone: Preto"],
  "album-e-toploader": [
    "Central Album - Color 3x3: Vermelho",
    "GEM Fichário Couro 3x3 - Azul Claro",
    "Central TopLoader - Rígido: Transparente",
  ],
};
const SEM_CATEGORIA = ["Central Tube - Prisma: Porta Playmat"];

const categoriasDe = (name) => ACCESSORY_CATEGORIES.filter((c) => c.match.test(name)).map((c) => c.slug);

test("cada acessório fica em uma categoria só, a certa", () => {
  for (const [slug, nomes] of Object.entries(NOMES)) {
    for (const nome of nomes) {
      assert.deepEqual(categoriasDe(nome), [slug], nome);
    }
  }
});

test("sem categoria: só o porta playmat, que aparece em /acessorios", () => {
  const todos = [...Object.values(NOMES).flat(), ...SEM_CATEGORIA];
  assert.deepEqual(todos.filter((nome) => categoriasDe(nome).length === 0), SEM_CATEGORIA);
});

test("pasta e fichário, com ou sem acento, são álbum", () => {
  for (const nome of ["Pasta 9 bolsos Preta", "Fichario Couro", "FICHÁRIO 3x3", "Álbum 4x4"]) {
    assert.deepEqual(categoriasDe(nome), ["album-e-toploader"], nome);
  }
});

test("a página da categoria lista os que entraram, e o texto fala deles", () => {
  const lista = [...Object.values(NOMES).flat(), ...SEM_CATEGORIA].map((name) => ({ name }));
  const vivas = Object.fromEntries(liveCategories(lista).map((c) => [c.category.slug, c.items.length]));
  assert.deepEqual(vivas, { sleeves: 6, "deck-box": 3, "slab-guard": 2, "album-e-toploader": 3 });
  assert.match(categoryBySlug("deck-box").summary, /Commander Box e Dice Box/);
  assert.match(categoryBySlug("album-e-toploader").summary, /fichário/);
});
