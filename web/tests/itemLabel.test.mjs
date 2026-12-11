import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { itemTraits, shortName, soldTraits } = await vite.ssrLoadModule("/src/itemLabel.ts");

test("nomes compridos que só mudam no começo ou no fim continuam diferentes", () => {
  const names = ["Triplo", "Quádruplo"].flatMap((size) =>
    ["Slowpoke", "Toxel"].map((who) => `(PT-BR) Blister ${size} Megaevolução 5 - Escuridão Total Exemplo ${who}`),
  );
  const short = names.map(shortName);
  assert.equal(new Set(short).size, names.length);
  assert.equal(short[0], "(PT-BR) Blister Triplo … Total Exemplo Slowpoke");
  assert.ok(short.every((s) => s.length <= 55));
});

test("nome que cabe fica igual, e um sem espaços é cortado assim mesmo", () => {
  assert.equal(shortName("x".repeat(52)), "x".repeat(52));
  assert.equal(shortName("x".repeat(80)), `${"x".repeat(26)} … ${"x".repeat(26)}`);
});

test("a venda separa cartas de mesmo nome por número, variante e idioma", () => {
  const card = { name: "Slowpoke", number: "079/198", set: "EXA", variant: "Reverse Foil PT", condition: "NM" };
  assert.equal(itemTraits(card), "079/198 · EXA · Reverse Foil · Português · NM");
  assert.equal(itemTraits({ ...card, variant: "Reverse Foil EN" }), "079/198 · EXA · Reverse Foil · Inglês · NM");
  assert.equal(itemTraits({ ...card, variant: "JP", condition: "" }), "079/198 · EXA · Japonês");
  assert.equal(itemTraits({ ...card, variant: "Textured KR" }), "079/198 · EXA · Textured KR · NM");
});

test("o que falta no item não deixa buraco", () => {
  assert.equal(itemTraits({ name: "Slowpoke", number: "", set: "" }), "");
  assert.equal(itemTraits({ name: "(PT-BR) Blister", number: "136637", set: "SEALED", kind: "sealed" }), "136637 · Português");
  assert.equal(itemTraits({ name: "Sleeve Azul", number: "", set: "ACESSORIO", kind: "accessory" }), "");
});

test("a linha da venda separa duas cartas de mesmo número e idioma diferente", () => {
  const card = { number: "079/198", variant: "Reverse Foil PT" };
  assert.equal(soldTraits(card), "079/198 Reverse Foil PT");
  assert.equal(soldTraits({ ...card, variant: "Reverse Foil EN" }), "079/198 Reverse Foil EN");
  assert.equal(soldTraits({ number: "", variant: "Foil" }), "Foil");
  assert.equal(soldTraits({ number: "136637", variant: "", kind: "sealed" }), "");
});
