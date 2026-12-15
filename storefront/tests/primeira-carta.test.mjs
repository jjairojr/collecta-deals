import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { ENVELOPE_NOTE, MAX_ENVELOPE_CARDS, shipsInOneEnvelope, showsEnvelopeNote } = await import("../lib/cards-envelope.ts");
const { isJapanese, manyJapanese, variantWithoutLanguage } = await import("../lib/card-language.ts");
const { GAME_BLURB } = await import("../lib/games.ts");
const { singleToCartLine } = await import("../lib/cart-lines.ts");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

const carta = (qty = 1, condition = "NM") => ({
  ...singleToCartLine({ kind: "single", slug: "a", sku: "a", name: "Carta", set: "M1L", number: "074", variant: "Foil JP", condition, price: 1049, qty: 30 }),
  qty,
});
const selado = { ...carta(), kind: "sealed", meta: "Pokémon" };
const acessorio = { ...carta(), kind: "accessory", meta: "ACESSORIO" };

test("envelope: só cartas avulsas comuns, até 20", () => {
  assert.equal(MAX_ENVELOPE_CARDS, 20);
  assert.equal(shipsInOneEnvelope([carta()]), true);
  assert.equal(shipsInOneEnvelope([carta(12), carta(8)]), true);
  assert.equal(shipsInOneEnvelope([carta(12), carta(9)]), false);
  assert.equal(shipsInOneEnvelope([carta(), selado]), false);
  assert.equal(shipsInOneEnvelope([carta(), acessorio]), false);
  for (const nota of ["PSA 10", "BGS 9.5", "CGC 10", "SGC 10", "TAG 10"]) {
    assert.equal(shipsInOneEnvelope([carta(), carta(1, nota)]), false, nota);
  }
  assert.equal(shipsInOneEnvelope([]), false);
});

test("envelope: faltando menos de R$ 200, continua quanto falta para o frete grátis", () => {
  assert.equal(showsEnvelopeNote([carta()], 58951), true);
  assert.equal(showsEnvelopeNote([carta()], 20000), true);
  assert.equal(showsEnvelopeNote([carta()], 19999), false);
  assert.equal(showsEnvelopeNote([carta(), selado], 58951), false);
});

test("envelope: o servidor põe as cartas num envelope só, e a frase não promete quanto o frete muda", () => {
  // Um volume só (o 1 do fim), seja qual for a espessura que o servidor escolher.
  const volumes = le("../internal/shipping/packaging.go").match(/product\("singles",[^\n]*/g);
  assert.deepEqual(volumes, ['product("singles", b, value, 1))']);
  assert.equal(ENVELOPE_NOTE, "As cartas vão juntas, com um frete só.");
  const resposta = le("components/singles/CategoryExtras.tsx").replace(/\s+/g, " ");
  assert.match(resposta, /As cartas avulsas comuns vão juntas, com um frete só\./);
  assert.doesNotMatch(ENVELOPE_NOTE + resposta, /mesmo (preço|valor|frete)|muda pouco/i);
});

test("idioma: só onde o cadastro diz JP", () => {
  for (const [versao, resto] of [["Foil JP", "Foil"], ["JP", ""], ["AR (JP)", "AR"], ["25th Anniversary Holo JP", "25th Anniversary Holo"]]) {
    assert.equal(isJapanese(versao), true, versao);
    assert.equal(variantWithoutLanguage(versao), resto);
  }
  for (const versao of [undefined, "", "Foil", "EN", "Foil EN", "ES", "Alternate Art", "JPN Promo"]) {
    assert.equal(isJapanese(versao), false, versao);
    assert.equal(variantWithoutLanguage(versao), versao ?? "");
  }
  // O nome e a coleção não contam: "(30th Celebration JP)" sem a marca na versão não ganha idioma.
  for (const f of ["components/SingleCard.tsx", "components/product/SingleDetailView.tsx"]) {
    assert.deepEqual([...new Set(le(f).match(/isJapanese\([^)]*\)/g))], ["isJapanese(item.variant)"], f);
  }
});

test("idioma: a abertura só avisa quando há muitas em japonês", () => {
  const lista = (jp, resto) => [...Array(jp).fill({ variant: "Foil JP" }), ...Array(resto).fill({})];
  assert.equal(manyJapanese(lista(134, 105)), true); // Pokémon em 11/12/2026
  assert.equal(manyJapanese(lista(1, 111)), false); // One Piece
  assert.equal(manyJapanese(lista(0, 171)), false); // Riftbound
  assert.equal(manyJapanese([]), false);
  // Sem dizer que toda carta traz o idioma: parte delas não tem idioma no cadastro.
  const abertura = le("components/singles/CategoryExtras.tsx");
  assert.match(abertura, /Muitas destas cartas são em japonês: elas trazem a palavra Japonês embaixo do nome\. "/);
  assert.doesNotMatch(abertura, /O idioma está em cada carta/);
});

test("idioma: a medição, o carrinho e o feed continuam com a versão do cadastro", () => {
  assert.equal(carta().meta, "M1L · 074 · Foil JP · NM");
  assert.match(le("lib/analytics.ts"), /item_variant: \[item\.variant, item\.condition, item\.language\]/);
});

test("a abertura das listas de cartas não promete selado", () => {
  assert.deepEqual(Object.keys(GAME_BLURB).sort(), ["onepiece", "pokemon", "riftbound"]);
  for (const [jogo, texto] of Object.entries(GAME_BLURB)) {
    assert.doesNotMatch(texto, /selad|lacrad|booster|box|bundle|deck/i, jogo);
  }
});
