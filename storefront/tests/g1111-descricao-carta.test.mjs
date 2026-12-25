import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1111: a meta description da carta diz a versão e "carta japonesa" quando houver, e cabe em
// 155: o fim sai frase por frase. Só dado inventado, fora a Chopper ST01-006 do pedido.
const { cardDescription, cardTitle, DESCRIPTION_MAX } = await import("../lib/titles.ts");
const { SEM_JUROS } = await import("../lib/payment.ts");

// "ZZ" é uma sigla inventada, sem nome: a coleção sai só como "ZZ".
const LABEL = { pokemon: "Pokémon", onepiece: "One Piece" };
const carta = (game, name, number, set, variant = "", extra = {}) => ({
  game,
  gameLabel: LABEL[game],
  name,
  number,
  set,
  variant,
  condition: "NM",
  ...extra,
});
const chopper = carta("onepiece", "Tony Tony.Chopper", "ST01-006", "ST01", "25th Anniversary Premium JP", { grade: "PSA 10", condition: "PSA 10" });

test("G1111.1: Chopper JP com versão e nota diz a versão e que é japonesa (141)", () => {
  const d = cardDescription(chopper);
  assert.equal(
    d,
    "Tony Tony.Chopper ST01-006 25th Anniversary Premium, carta japonesa de One Piece, coleção Straw Hat Crew (ST01), condição PSA 10. Em estoque.",
  );
  assert.equal(d.length, 141);
  assert.equal(d.split("PSA 10").length, 2, d);
  // A nota escrita no nome não entra de novo.
  assert.equal(cardDescription({ ...chopper, name: "Tony Tony.Chopper (PSA 10 GEM MT)" }), d);
  // Esgotada: versão e idioma ficam, o fim sai.
  const esgotada = cardDescription({ ...chopper, soldOut: true });
  assert.equal(esgotada, "Tony Tony.Chopper ST01-006 25th Anniversary Premium, carta japonesa de One Piece, coleção Straw Hat Crew (ST01), está esgotada na Collecta.");
  assert.equal(esgotada.length, 139);
});

test("G1111.2: sem versão, o acabamento não entra e não diz japonesa (148)", () => {
  const samurott = carta("pokemon", "Hisuian Samurott VSTAR (#102/189)", "102", "ASR", "Foil", { condition: "MP" });
  const d = cardDescription(samurott);
  assert.equal(d, "Hisuian Samurott VSTAR 102/189 de Pokémon, coleção Estrelas Radiantes (ASR), condição MP. Em estoque, conferida uma a uma. Envio para todo o Brasil.");
  assert.equal(d.length, 148);
  assert.doesNotMatch(d, /Foil|japonesa/);
  assert.equal(cardDescription({ ...samurott, variant: "" }), d);
  assert.equal(
    cardDescription({ ...samurott, soldOut: true }),
    "Hisuian Samurott VSTAR 102/189 de Pokémon, coleção Estrelas Radiantes (ASR), está esgotada na Collecta. Pergunte pelo WhatsApp se vai voltar ao estoque.",
  );
});

test("G1111.3: slab com versão, a nota sai só na condição (149)", () => {
  const charizard = carta("pokemon", "Charizard ex", "199", "MEW", "Special Illustration Rare PSA 10", { grade: "PSA 10", condition: "PSA 10" });
  const d = cardDescription(charizard);
  assert.equal(d, "Charizard ex 199 Special Illustration Rare de Pokémon, coleção 151 (MEW), condição PSA 10. Em estoque, conferida uma a uma. Envio para todo o Brasil.");
  assert.equal(d.length, 149);
  assert.equal(d.split("PSA 10").length, 2, d);
  // A nota escrita no nome, sem parênteses, também não entra de novo.
  assert.equal(cardDescription({ ...charizard, name: "Charizard ex PSA 10" }), d);
});

test("G1111.4: japonesa só com JP; a versão não repete o nome", () => {
  const jp = cardDescription(carta("pokemon", "Hop's Trevenant", "204", "M2A", "Foil JP"));
  assert.equal(jp, "Hop's Trevenant 204, carta japonesa de Pokémon, coleção M2A, condição NM. Em estoque, conferida uma a uma. Envio para todo o Brasil.");
  assert.equal(cardDescription(carta("pokemon", "Hop's Trevenant (JPN)", "204", "M2A")), jp);
  assert.doesNotMatch(cardDescription(carta("pokemon", "Hop's Trevenant", "204", "M2A", "PT")), /japonesa|PT/);
  assert.doesNotMatch(cardDescription(carta("pokemon", "Hop's Trevenant", "204", "M2A", "EN")), /japonesa|EN/);
  const luffy = cardDescription(carta("onepiece", "Monkey.D.Luffy Alternate Art", "OP05-119", "OP05", "Alternate Art"));
  assert.equal(luffy.split("Alternate Art").length, 2, luffy);
});

test("G1111.5: o fim sai frase por frase, nesta ordem; a 1ª frase fica sempre", () => {
  const ends = [
    ` Em estoque, conferida uma a uma. Envio para todo o Brasil, Pix ou cartão em até 6x${SEM_JUROS}.`,
    " Em estoque, conferida uma a uma. Envio para todo o Brasil.",
    " Em estoque, conferida uma a uma.",
    " Em estoque.",
    "",
  ];
  const soldEnds = [" Pergunte pelo WhatsApp se vai voltar ao estoque. Envio para todo o Brasil e retirada em Goiânia.", " Pergunte pelo WhatsApp se vai voltar ao estoque.", ""];
  const seen = [];
  const soldSeen = [];
  for (let k = 0; k <= 140; k++) {
    const item = carta("pokemon", `Mew${"x".repeat(k)}`, "151", "ZZ");
    const first = `Mew${"x".repeat(k)} 151 de Pokémon, coleção ZZ, condição NM.`;
    const d = cardDescription(item);
    const i = ends.findIndex((e) => d === first + e);
    assert.ok(i >= 0, d);
    // O 1º final que cabe: o anterior não cabia.
    assert.ok(d.length <= DESCRIPTION_MAX || i === ends.length - 1, d);
    if (i > 0) assert.ok((first + ends[i - 1]).length > DESCRIPTION_MAX, d);
    if (seen.at(-1) !== i) seen.push(i);
    const soldFirst = `Mew${"x".repeat(k)} 151 de Pokémon, coleção ZZ, está esgotada na Collecta.`;
    const s = cardDescription({ ...item, soldOut: true });
    const j = soldEnds.findIndex((e) => s === soldFirst + e);
    assert.ok(j >= 0, s);
    assert.ok(s.length <= DESCRIPTION_MAX || j === soldEnds.length - 1, s);
    if (j > 0) assert.ok((soldFirst + soldEnds[j - 1]).length > DESCRIPTION_MAX, s);
    if (soldSeen.at(-1) !== j) soldSeen.push(j);
  }
  assert.deepEqual(seen, [0, 1, 2, 3, 4]);
  assert.deepEqual(soldSeen, [0, 1, 2]);
  assert.equal(DESCRIPTION_MAX, 155);
});

test("G1111.6: sem preço, o title não muda e a página usa a descrição", () => {
  for (const item of [chopper, { ...chopper, soldOut: true }]) {
    assert.doesNotMatch(cardDescription(item), /R\$|Preço/);
  }
  assert.equal(cardTitle(chopper), cardTitle({ ...chopper, condition: "NM" }));
  const pagina = readFileSync(new URL("../app/carta/[slug]/page.tsx", import.meta.url), "utf8");
  assert.match(pagina, /description: cardDescription\(item\),/);
});
