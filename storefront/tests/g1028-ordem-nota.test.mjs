import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1028: a nota que já está no nome vai para depois do número ("Charizard ex 199 PSA 10", não
// "Charizard ex PSA 10 199"), no título, no h1 e no Product.name. O Product.name segue a ordem
// do h1: "{nome} {número} {nota} {variante}", e desde a G1110 leva " – {Coleção} – {Jogo}" no
// fim. Só dado inventado.
process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";

const { cardHeading, withoutGrade } = await import("../lib/grade.ts");
const { cardTitle } = await import("../lib/titles.ts");
const { singleProductJsonLd } = await import("../lib/seo.ts");

const slab = (over = {}) => ({
  slug: "pokemon-carta-inventada-009-psa-10",
  game: "pokemon",
  gameLabel: "Pokémon",
  name: "Cleffa",
  number: "009",
  set: "Coleção Inventada",
  variant: "",
  condition: "PSA 10",
  grade: "PSA 10",
  language: "",
  price: 100,
  qty: 1,
  soldOut: false,
  ...over,
});
const tres = (s) => [cardTitle(s), cardHeading(s), singleProductJsonLd(s).name];
const vezes = (t, w) => t.split(w).length - 1;

test("G1028.6: a nota escrita no nome vai para depois do número, com ou sem parênteses", () => {
  for (const name of ["Cleffa PSA 10", "Cleffa (PSA 10)", "Cleffa ( PSA 10 )", "Cleffa psa 10", "Cleffa PSA  10", "Cleffa PSA-10"]) {
    const s = slab({ name });
    assert.equal(cardHeading(s), "Cleffa 009 PSA 10", name);
    assert.equal(singleProductJsonLd(s).name, "Cleffa 009 PSA 10 – Coleção Inventada – Carta Pokémon", name);
    assert.ok(cardTitle(s).startsWith("Cleffa 009 PSA 10 – "), cardTitle(s));
  }
  // No meio do nome também; sobra um espaço só.
  assert.equal(cardHeading(slab({ name: "Cleffa PSA 10 Promo" })), "Cleffa Promo 009 PSA 10");
});

test("G1028.7: com variante, a ordem é nome, número, nota e variante, igual nos três", () => {
  const s = slab({ name: "Cleffa PSA 10", variant: "Holo", set: "Teste" });
  assert.equal(cardHeading(s), "Cleffa 009 PSA 10 Holo");
  assert.equal(singleProductJsonLd(s).name, `${cardHeading(s)} – Teste – Carta Pokémon`);
  assert.ok(cardTitle(s).startsWith("Cleffa 009 PSA 10 Holo – "), cardTitle(s));
  // A slab com a nota só no cadastro: o Product.name passa a ter a nota antes da variante.
  const cadastro = slab({ variant: "Holo" });
  assert.equal(singleProductJsonLd(cadastro).name, "Cleffa 009 PSA 10 Holo – Coleção Inventada – Carta Pokémon");
});

test("G1028.8: nota quebrada e as outras graduadoras", () => {
  const casos = [
    ["Mew BGS 9.5", "BGS 9.5", "Mew 009 BGS 9.5"],
    ["Mew CGC 10", "CGC 10", "Mew 009 CGC 10"],
    ["Mew (TAG 10)", "TAG 10 GEM MT", "Mew 009 TAG 10"],
  ];
  for (const [name, grade, h1] of casos) {
    const s = slab({ name, grade, condition: grade });
    for (const t of tres(s)) assert.ok(t.startsWith(h1), `${name}: ${t}`);
  }
});

test("G1028.9: a nota sai do nome uma vez só, e só ela", () => {
  // Nome e variante com a nota: ela fica uma vez, depois do número.
  const dupla = slab({ name: "Cleffa PSA 10", variant: "PSA 10" });
  for (const t of tres(dupla)) assert.equal(vezes(t, "PSA 10"), 1, t);
  assert.equal(cardHeading(dupla), "Cleffa 009 PSA 10");
  // Outra nota no nome não é a do cadastro: nada sai do nome.
  assert.equal(withoutGrade("Cleffa PSA 100", "PSA 10"), "Cleffa PSA 100");
  assert.equal(withoutGrade("Cleffa XPSA 10", "PSA 10"), "Cleffa XPSA 10");
  assert.equal(withoutGrade("Cleffa PSA 10.5", "PSA 10"), "Cleffa PSA 10.5");
  assert.equal(withoutGrade("Cleffa PSA 10,5", "PSA 10"), "Cleffa PSA 10,5");
  assert.equal(withoutGrade("Cleffa PSA 9", "PSA 10"), "Cleffa PSA 9");
  // Só a primeira vez sai.
  assert.equal(withoutGrade("PSA 10 Cleffa PSA 10", "PSA 10"), "Cleffa PSA 10");
});

test("G1028.10: sem nota, ou com o nome só da nota, o nome fica como está", () => {
  assert.equal(withoutGrade("Cleffa PSA 10", undefined), "Cleffa PSA 10");
  assert.equal(withoutGrade("Cleffa PSA 10", ""), "Cleffa PSA 10");
  assert.equal(withoutGrade("Cleffa PSA 10", "GEM MT"), "Cleffa PSA 10");
  assert.equal(withoutGrade("PSA 10", "PSA 10"), "PSA 10");
  // Sem nota, nem o espaço do cadastro muda.
  assert.equal(withoutGrade(" Cleffa  Promo", undefined), " Cleffa  Promo");
  const semNota = slab({ name: "Cleffa PSA 10", grade: undefined, condition: "NM" });
  assert.equal(cardHeading(semNota), "Cleffa PSA 10 009");
  assert.equal(singleProductJsonLd(semNota).name, "Cleffa PSA 10 009 – Coleção Inventada – Carta Pokémon");
  // Carta sem nota, com variante: o h1 de antes, com a coleção e o jogo (G1110).
  const carta = slab({ name: "Psyduck", number: "199", variant: "Art Rare", grade: undefined, condition: "NM" });
  assert.equal(singleProductJsonLd(carta).name, "Psyduck 199 Art Rare – Coleção Inventada – Carta Pokémon");
});
