import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1028: no h1 da slab, "PSA" e "10" ficam na mesma linha (espaço fixo, U+00A0).
// Só o h1 muda. O título, o Product.name e o card da lista seguem com espaço normal.
// Regra em review/design.md, seção "G1028 + selo do checkout". Só dado inventado.
process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";

const { cardHeading, keepGradeTogether } = await import("../lib/grade.ts");
const { cardTitle } = await import("../lib/titles.ts");
const { singleProductJsonLd } = await import("../lib/seo.ts");

const NBSP = "\u00A0";
const fixos = (s) => s.split(NBSP).length - 1;
const slab = (over = {}) => ({
  slug: "pokemon-carta-inventada-009-psa-10",
  game: "pokemon",
  gameLabel: "Pokémon",
  name: "Cleffa",
  number: "009",
  set: "Coleção Inventada",
  variant: "25th Anniversary Holo JP",
  condition: "PSA 10",
  grade: "PSA 10",
  language: "JP",
  price: 100,
  qty: 1,
  soldOut: false,
  ...over,
});

test("G1028.1: no h1 do Cleffa, só o espaço entre PSA e 10 vira fixo", () => {
  const h1 = keepGradeTogether(cardHeading(slab()));
  assert.equal(h1, `Cleffa 009 PSA${NBSP}10 25th Anniversary Holo JP`);
  assert.equal(fixos(h1), 1);
  assert.equal(h1.replaceAll(NBSP, " "), cardHeading(slab()));
});

test("G1028.2: vale para as 5 graduadoras, com nota quebrada", () => {
  const casos = [
    ["Mew GG10 BGS 9.5 Full Art", `Mew GG10 BGS${NBSP}9.5 Full Art`],
    ["Carta 001 CGC 10", `Carta 001 CGC${NBSP}10`],
    ["Carta 002 SGC 9", `Carta 002 SGC${NBSP}9`],
    ["Carta 003 TAG 10 JP", `Carta 003 TAG${NBSP}10 JP`],
    ["Carta 004 PSA 8", `Carta 004 PSA${NBSP}8`],
  ];
  for (const [entra, sai] of casos) assert.equal(keepGradeTogether(entra), sai, entra);
});

test("G1028.3: carta sem nota e texto sem graduadora saem iguais", () => {
  const semNota = slab({ condition: "NM", grade: undefined, name: "Psyduck", number: "199" });
  assert.equal(keepGradeTogether(cardHeading(semNota)), cardHeading(semNota));
  for (const t of ["Psyduck 199 Art Rare JP", "Mew GG10 Full Art", "Tagged 10 Promo", "Booster PSA Box"]) {
    assert.equal(keepGradeTogether(t), t);
  }
});

test("G1028.4: cardHeading, título e Product.name da slab seguem com espaço normal; a página usa o espaço fixo só no h1", () => {
  for (const t of [cardHeading(slab()), cardTitle(slab()), singleProductJsonLd(slab()).name]) {
    assert.equal(fixos(t), 0, t);
    assert.ok(t.includes("PSA 10"), t);
  }
  const view = readFileSync(new URL("../components/product/SingleDetailView.tsx", import.meta.url), "utf8");
  assert.equal(view.split("keepGradeTogether(").length - 1, 1, "só o h1 usa o espaço fixo");
  // G1110: o h1 é o nome limpo, da mesma conta do Product.name.
  assert.match(view, /<h1 [^>]*>\s*\{keepGradeTogether\(cardName\(item\)\)\}\s*<\/h1>/);
  const card = readFileSync(new URL("../components/SingleCard.tsx", import.meta.url), "utf8");
  assert.ok(!card.includes("keepGradeTogether"), "o card da lista não muda");
});

test("G1028.5: só em maiúscula; \"Tag 5\", \"tag 5\" e \"psa 8\" ficam com espaço normal", () => {
  for (const t of ["Carta Tag 5 Promo", "Carta tag 5 Promo", "Carta 004 psa 8", "Carta Bgs 9.5", "Carta 005 Cgc 10"]) {
    assert.equal(keepGradeTogether(t), t, t);
  }
  const misto = "Tag 5 Team 010 PSA 10";
  assert.equal(keepGradeTogether(misto), `Tag 5 Team 010 PSA${NBSP}10`);
  assert.equal(keepGradeTogether("Carta BGS 9 e PSA 10"), `Carta BGS${NBSP}9 e PSA${NBSP}10`);
  assert.equal(fixos(keepGradeTogether(cardHeading(slab({ name: "Tag 5 Team" })))), 1);
});
