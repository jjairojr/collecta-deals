import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G391 (Designer, design.md "#489, #488, #486, G391 e G650", item 3, e o hífen na seção
// "G1013"): colado ou com hífen dá o mesmo que separado. Separa só quando a esquerda é um
// código de coleção do catálogo e a direita é só número. "sv8", "sv151", "pikachu25",
// "pikachu-25", "charizard-ex", "OP05-069" e "ST10-001" ficam como hoje.
const { searchCatalog, searchGame } = await import("../lib/search.ts");

const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
// Cartas de teste, com nome e preço de teste. Nada do estoque real.
const T = (o) => ({ kind: "single", game: "onepiece", language: "", condition: "NM", variant: "", price: 10, qty: 1, ...o });
const TESTE = [
  T({ slug: "t-op05-069", name: "Carta Teste A", set: "OP05", number: "OP05-069" }),
  T({ slug: "t-op05-069-p", name: "Carta Teste A", set: "OP05", number: "OP05-069", variant: "Parallel" }),
  T({ slug: "t-op05-070", name: "Carta Teste B", set: "OP05", number: "OP05-070" }),
  T({ slug: "t-st10-001", name: "Carta Teste C", set: "ST10", number: "ST10-001" }),
  T({ slug: "t-st10-002", name: "Carta Teste D", set: "ST10", number: "ST10-002" }),
  // "EX" é palavra do nome, não código de coleção: "ex8" não pode virar "ex 8".
  T({ slug: "t-ex-8", game: "pokemon", name: "Carta Teste EX", set: "TST", number: "8" }),
];
const CATALOG = {
  singles: [...raw.singles.map((s) => ({ kind: "single", set: "", language: "", ...s })), ...TESTE],
  sealed: raw.sealed.map((s) => ({ kind: "sealed", set: "", ...s })),
  accessories: raw.accessories.map((s) => ({ kind: "accessory", game: "acessorios", set: "", ...s })),
  soldOut: { singles: [], sealed: [], accessories: [] },
};

const ver = (term) => {
  const r = searchCatalog(CATALOG, term);
  return { sealed: r.sealed.map((p) => p.slug), singles: r.singles.map((p) => p.slug), accessories: r.accessories.map((p) => p.slug) };
};
const igual = (colado, separado) => assert.deepEqual(ver(colado), ver(separado), `${colado} = ${separado}`);

test("G391: MEW199 e mew199 dão o mesmo que mew 199, o Charizard ex 199 da MEW", () => {
  const separado = ver("mew 199");
  assert.equal(separado.singles.length, 1);
  const carta = CATALOG.singles.find((s) => s.slug === separado.singles[0]);
  assert.deepEqual([carta.name, carta.set, carta.number], ["Charizard ex", "MEW", "199"]);
  igual("MEW199", "mew 199");
  igual("mew199", "mew 199");
});

test("G391: op05069 e OP05069 dão a carta OP05-069, todas as versões", () => {
  assert.deepEqual(ver("OP05-069").singles.sort(), ["t-op05-069", "t-op05-069-p"]);
  igual("op05069", "OP05-069");
  igual("OP05069", "OP05-069");
});

test("G391: st10001 dá a carta ST10-001", () => {
  assert.deepEqual(ver("ST10-001").singles, ["t-st10-001"]);
  igual("st10001", "ST10-001");
});

test("G391: op05 segue igual a hoje, o código da coleção", () => {
  assert.deepEqual(ver("op05").singles.sort(), ["t-op05-069", "t-op05-069-p", "t-op05-070"]);
  igual("op05", "OP05");
});

test("G391: sv8, sv151 e nome de carta comum colado ficam como hoje, sem separar", () => {
  const nada = { sealed: [], singles: [], accessories: [] };
  // Hoje "sv8" e "pikachu25" dão zero no catálogo de teste, na main e no #488.
  for (const t of ["sv8", "pikachu25"]) {
    assert.deepEqual(ver(t), nada, t);
  }
  // "sv" já é começo de código no catálogo ("SV9 117"): "sv 8" vira "sv8" e dá o mesmo.
  igual("sv 8", "sv8");
  // "sv151": na main dá zero; com o apelido "sv 151" da MEW (lote 296), dá a MEW. Nos dois, igual a "sv 151".
  igual("sv151", "sv 151");
  // Separado, "ex 8" acha a carta de teste; colado, não: "ex" não é código de coleção.
  assert.deepEqual(ver("ex 8").singles, ["t-ex-8"]);
  assert.deepEqual(ver("ex8"), nada);
});

test("G391: colado com o total dá o mesmo que separado", () => {
  igual("mew199/165", "mew 199/165");
});

test("G391: MEW-199 com hífen dá o mesmo que mew 199, com e sem o total", () => {
  igual("MEW-199", "mew 199");
  igual("mew-199", "mew 199");
  igual("MEW-199/165", "mew 199/165");
  // Hífen com espaço em volta, como sai de uma cópia (caso do Designer, 14800).
  igual("MEW - 199", "mew 199");
  assert.equal(ver("MEW-199").singles.length, 1);
});

test("G391: OP05-069 e ST10-001 com hífen ficam como hoje", () => {
  assert.deepEqual(ver("OP05-069").singles.sort(), ["t-op05-069", "t-op05-069-p"]);
  assert.deepEqual(ver("op05-069").singles.sort(), ["t-op05-069", "t-op05-069-p"]);
  assert.deepEqual(ver("ST10-001").singles, ["t-st10-001"]);
});

test("G391: hífen fora de código de coleção não muda nada", () => {
  const nada = { sealed: [], singles: [], accessories: [] };
  // "pikachu-25" segue zero, como hoje; "ex-8" e "sv-8" também: a esquerda não é coleção.
  for (const t of ["pikachu-25", "ex-8", "sv-8"]) {
    assert.deepEqual(ver(t), nada, t);
  }
  // "charizard-ex": a direita não é número. Igual a "charizard ex", como hoje.
  igual("charizard-ex", "charizard ex");
  assert.deepEqual(ver("charizard-ex").singles.sort(), ["pokemon-charizard-ex-199-special-illustration-rare-psa-10", "pokemon-charizard-ex-223-mp"]);
});

test("G391: sv8 não vira sv 8, nem num catálogo sem código SV (mutante \"sv8 separado\")", () => {
  // Sem a carta "SV9 117", "sv" deixa de ser começo de código e "sv 8" fica em 2 palavras.
  // Uma carta de teste com "SV" no nome e número 8 mostra se o "sv8" foi separado.
  const semSv = {
    ...CATALOG,
    singles: [
      ...CATALOG.singles.filter((s) => !/\bsv\d/i.test(`${s.name} ${s.set} ${s.number}`)),
      T({ slug: "t-sv-8", game: "pokemon", name: "Carta Teste SV", set: "TST", number: "8" }),
    ],
  };
  const v = (term) => searchCatalog(semSv, term).singles.map((p) => p.slug);
  assert.deepEqual(v("sv 8"), ["t-sv-8"]);
  assert.deepEqual(v("sv8"), []);
  assert.deepEqual(v("sv-8"), []);
  // O MEW segue separando nesse catálogo.
  assert.equal(v("MEW199").length, 1);
});

test("G391: o jogo do termo colado é o mesmo do separado", () => {
  for (const t of ["MEW199", "MEW-199", "mew199/165"]) {
    assert.equal(searchGame(CATALOG, t), searchGame(CATALOG, "mew 199"), t);
  }
  assert.equal(searchGame(CATALOG, "MEW199"), "pokemon");
});

test("G391: código de uma letra só não separa", () => {
  // "P" é coleção de promo no catálogo de teste, mas "p25" não vira "p 25", que acha outra carta.
  assert.ok(CATALOG.singles.some((s) => s.set === "P"));
  assert.deepEqual(ver("p25"), { sealed: [], singles: [], accessories: [] });
});

// Casos do Designer (Lead, 14800): coleção com algarismo no código. Catálogo à parte, para
// não mudar os casos de "sv8" sozinho acima. Cartas de teste, com nome de teste.
const comSv8 = {
  ...CATALOG,
  singles: [
    ...CATALOG.singles,
    T({ slug: "t-sv8-25", game: "pokemon", name: "Carta Teste E", set: "SV8", number: "25" }),
    T({ slug: "t-sv8-26", game: "pokemon", name: "Carta Teste F", set: "SV8", number: "26" }),
    T({ slug: "t-don-001", name: "DON!! Card (Carta Teste G)", set: "DON", number: "DON-001" }),
    T({ slug: "t-don-002", name: "DON!! Card (Carta Teste H)", set: "DON", number: "DON-002" }),
    // Número com hífen cuja esquerda não é coleção: tem de ficar inteiro.
    T({ slug: "t-xy9-12", game: "pokemon", name: "Carta Teste K", set: "TST", number: "XY9-12" }),
  ],
};
const em = (term) => searchCatalog(comSv8, term).singles.map((p) => p.slug).sort();

test("G391: sv8-25 com hífen dá o mesmo que sv8 25", () => {
  assert.deepEqual(em("sv8 25"), ["t-sv8-25"]);
  assert.deepEqual(em("sv8-25"), ["t-sv8-25"]);
  assert.deepEqual(em("SV8-25"), ["t-sv8-25"]);
  assert.deepEqual(em("sv8 - 25"), ["t-sv8-25"]);
});

test("G391: com a SV8 no catálogo, sv8 sozinho e OP05-069 ficam como hoje", () => {
  assert.deepEqual(em("sv8"), ["t-sv8-25", "t-sv8-26"]);
  assert.deepEqual(em("OP05-069"), ["t-op05-069", "t-op05-069-p"]);
  assert.deepEqual(em("ST10-001"), ["t-st10-001"]);
  assert.deepEqual(em("op05"), ["t-op05-069", "t-op05-069-p", "t-op05-070"]);
});

test("G391: DON-001, carta DON!! de One Piece, segue achando a carta", () => {
  // "DON" é coleção só de letras no feed público, e o número da carta já traz o código.
  assert.deepEqual(em("DON-001"), ["t-don-001"]);
  assert.deepEqual(em("don-001"), ["t-don-001"]);
  assert.deepEqual(em("don 001"), ["t-don-001"]);
  assert.deepEqual(em("don"), ["t-don-001", "t-don-002"]);
});

test("G391: número com hífen fica achando a própria carta, com ou sem coleção na esquerda", () => {
  // Os números com hífen do catálogo de teste (OP17-062, OP07-119...) acham a carta deles.
  const numeros = [...new Set(CATALOG.singles.map((s) => s.number).filter((n) => /^[A-Za-z]+\d[A-Za-z\d]*-\d+$/.test(n)))];
  assert.ok(numeros.length >= 8, `${numeros.length} números`);
  for (const n of numeros) {
    const achou = searchCatalog(CATALOG, n).singles;
    assert.ok(achou.some((p) => p.number === n), n);
  }
  // "XY9" não é coleção: "XY9-12" não separa e acha a carta.
  assert.deepEqual(em("XY9-12"), ["t-xy9-12"]);
});
