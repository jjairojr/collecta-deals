import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1090 parte 2: o nome da coleção vale como a versão. Com ou sem versão, ele só vira a
// sigla acima de 72. Regra do Designer em review/design.md, seção "G1090 · título da carta
// quando passa de 60". Só dado inventado, fora a Samurott do pedido.
const { cardTitle } = await import("../lib/titles.ts");

const LABEL = { pokemon: "Pokémon", onepiece: "One Piece" };
const carta = (game, name, number, set, variant = "", grade) => ({ game, gameLabel: LABEL[game], name, number, set, variant, ...(grade ? { grade } : {}) });

test("G1090.1: a Samurott fica com o nome da coleção em português (61)", () => {
  const samurott = carta("pokemon", "Hisuian Samurott VSTAR", "102/189", "ASR");
  const t = cardTitle(samurott);
  assert.equal(t, "Hisuian Samurott VSTAR 102/189 – Estrelas Radiantes – Pokémon");
  assert.equal(t.length, 61);
  assert.ok(!t.includes("ASR"), t);
  // 1º sai o acabamento, 2º a marca: com "Foil" o título é o mesmo.
  assert.equal(cardTitle({ ...samurott, variant: "Foil" }), t);
  assert.ok(!t.includes("Collecta"), t);
});

test("G1090.2: nota da slab e JP ficam, com o nome da coleção", () => {
  const samurott = (variant, grade) => cardTitle(carta("pokemon", "Hisuian Samurott VSTAR", "102/189", "ASR", variant, grade));
  assert.equal(samurott("", "PSA 10"), "Hisuian Samurott VSTAR 102/189 PSA 10 – Estrelas Radiantes – Pokémon");
  assert.equal(samurott("", "PSA 10").length, 68);
  assert.equal(samurott("JP"), "Hisuian Samurott VSTAR 102/189 JP – Estrelas Radiantes – Pokémon");
  assert.equal(samurott("JP").length, 64);
});

test("G1090.3: até 72 fica o nome da coleção; com 73 ou mais, a sigla", () => {
  const nome = (name) => cardTitle(carta("pokemon", name, "102/189", "ASR"));
  const com72 = nome("Samurott Inventado de Teste Longo");
  assert.equal(com72, "Samurott Inventado de Teste Longo 102/189 – Estrelas Radiantes – Pokémon");
  assert.equal(com72.length, 72);
  // Com o nome em PT daria 73: segue na sigla.
  assert.equal("Samurott Inventado de Teste Longoo 102/189 – Estrelas Radiantes – Pokémon".length, 73);
  assert.equal(nome("Samurott Inventado de Teste Longoo"), "Samurott Inventado de Teste Longoo 102/189 – ASR – Pokémon");
  // Muito maior que 72: sai a coleção, como hoje.
  assert.equal(
    nome("Samurott Inventado de Teste Com Nome Comprido Demais Para Caber"),
    "Samurott Inventado de Teste Com Nome Comprido Demais Para Caber 102/189 – Pokémon",
  );
});

test("G1090.4: o que já cabia em 60 fica igual, com a marca", () => {
  assert.equal(cardTitle(carta("pokemon", "Pikachu", "025", "ASR")), "Pikachu 025 – Estrelas Radiantes – Pokémon | Collecta");
  assert.equal(cardTitle(carta("pokemon", "Pikachu", "025", "ASR", "Foil")), "Pikachu 025 Foil – Estrelas Radiantes – Pokémon | Collecta");
  // Sem a marca cabe em 60: saem o acabamento e a marca, a coleção fica.
  assert.equal(cardTitle(carta("pokemon", "Pikachu Inventado", "025", "ASR", "Foil")), "Pikachu Inventado 025 – Estrelas Radiantes – Pokémon");
});

test("G1090.5: One Piece e slab com cert ficam iguais a hoje", () => {
  const casos = [
    [carta("onepiece", "Capitão Inventado de Teste Com Nome", "OP05-037", "OP05"), "Capitão Inventado de Teste Com Nome OP05-037 – One Piece"],
    [carta("onepiece", "Capitão Inventado de Teste Com Nome Bem Comprido Para o Teto", "OP05-037", "OP05"), "Capitão Inventado de Teste Com Nome Bem Comprido Para o Teto OP05-037"],
    [carta("onepiece", "Nami Inventada", "OP01-016", "OP01", "Parallel"), "Nami Inventada OP01-016 Parallel – Romance Dawn – One Piece"],
    [carta("onepiece", "Capitão Inventado de Teste Com Nome", "P-001", "P"), "Capitão Inventado de Teste Com Nome P-001 – One Piece"],
    [carta("pokemon", "Dragonite Inventado VSTAR", "293", "S-P", "Promo cert 1234 JP", "PSA 10"), "Dragonite Inventado VSTAR 293 PSA 10 Promo cert 1234 JP – S-P – Pokémon"],
  ];
  for (const [item, esperado] of casos) assert.equal(cardTitle(item), esperado);
});

test("G1090.6: no código, a regra dos 72 da coleção não pede mais a versão", () => {
  const src = readFileSync(new URL("../lib/titles.ts", import.meta.url), "utf8");
  assert.match(src, /if \(full && short && !title\.includes\(full\) && build\(version, false, full\)\.length <= TITLE_CAP\)/);
  assert.doesNotMatch(src, /if \(version && full && short/);
});
