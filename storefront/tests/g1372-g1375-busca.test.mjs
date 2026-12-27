import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1372 (Explorer 27/12, "busca que não acha", piora 2): "mega evolução" dizia "esgotado" com os
// produtos "Megaevolução" em estoque, e "mega evolucao reinado delta" dava 0. O cadastro e o nome
// da coleção escrevem junto; agora "megaevolução" tem o apelido "mega evolução".
// G1375 (piora 5): "op09 booster box" caía na tela genérica, sem o "Não temos selado da OP09" que
// "caixa op09" mostra. As palavras de selado não contam mais no limite de palavras.
// Catálogo inventado, com nomes no formato do ar.
const { searchCatalog, missingSealedNoResults } = await import("../lib/search.ts");

let n = 0;
const selado = (name, extra = {}) => ({
  kind: "sealed", slug: `selado-${++n}`, sku: `s${n}`, game: "pokemon", gameLabel: "Pokémon", name, set: "", meta: "",
  language: "Português", price: 5000, qty: 2, ...extra,
});
const carta = (name, set, number, extra = {}) => ({
  kind: "single", slug: `carta-${++n}`, sku: `c${n}`, game: "pokemon", gameLabel: "Pokémon", name, set, number,
  condition: "NM", language: "EN", price: 1990, qty: 1, ...extra,
});
const catalogo = ({ singles = [], sealed = [], soldOut = {} } = {}) => ({
  singles, sealed, accessories: [],
  soldOut: { singles: [], sealed: [], accessories: [], ...soldOut },
  redirects: new Map(), games: [], navGames: [], live: false,
});
const slugs = (list) => list.map((p) => p.slug).sort();

const REINADO = [
  selado("Booster Avulso - Megaevolução - Reinado Delta", { price: 1090 }),
  selado("Blister Unitário - Megaevolução 6 - Reinado Delta", { price: 1390 }),
];
const MEGA = [...REINADO, selado("Booster Box Megaevolução 2 - Teste"), selado("Elite Trainer Box Megaevolução - Teste")];
const CARTA_MEG = carta("Mega Lucario ex Inventado", "MEG", "077/132");
const OUTRO = selado("Booster Avulso - Escarlate e Violeta - Teste");
// O único com "Mega Evolução" separado está esgotado: era ele que a busca mostrava.
const BUNDLE_ESGOTADO = selado("Booster Bundle Mega Evolução - Escuridão Absoluta", { soldOut: true, qty: 0 });
const CAT = catalogo({ singles: [CARTA_MEG], sealed: [...MEGA, OUTRO], soldOut: { sealed: [BUNDLE_ESGOTADO] } });

test("G1372.1 \"mega evolução\" acha os Megaevolução em estoque, e não a tela de esgotado", () => {
  for (const term of ["mega evolução", "mega evolucao", "Mega Evolução", "mega-evolução"]) {
    const r = searchCatalog(CAT, term);
    assert.deepEqual(slugs(r.sealed), slugs(MEGA), term);
    assert.deepEqual(slugs(r.singles), [CARTA_MEG.slug], `${term}: a carta da coleção MEG`);
    assert.equal(r.soldOut.length, 0, `${term}: não cai no esgotado`);
  }
  // O outro booster não tem Megaevolução.
  assert.ok(!searchCatalog(CAT, "mega evolução").sealed.includes(OUTRO));
});

test("G1372.2 \"mega evolucao reinado delta\" acha os 2 do Reinado Delta", () => {
  for (const term of ["mega evolucao reinado delta", "mega evolução reinado delta", "reinado delta mega evolução"]) {
    assert.deepEqual(slugs(searchCatalog(CAT, term).sealed), slugs(REINADO), term);
  }
});

test("G1372.3 junto segue achando, e o contrário já valia (o campo é colado)", () => {
  assert.deepEqual(slugs(searchCatalog(CAT, "megaevolução").sealed), slugs(MEGA));
  assert.deepEqual(slugs(searchCatalog(CAT, "mega evolution").singles), [CARTA_MEG.slug], "o nome em inglês segue");
  const separado = selado("Mini Lata Mega Evolução - Teste");
  const cat = catalogo({ sealed: [separado, OUTRO] });
  assert.deepEqual(slugs(searchCatalog(cat, "megaevolucao").sealed), [separado.slug]);
  // "evolução" sozinho não vira apelido de nada novo.
  assert.equal(searchCatalog(catalogo({ sealed: [OUTRO] }), "mega evolução").total, 0);
});

const OP = (name, set, number) => carta(name, set, number, { game: "onepiece", gameLabel: "One Piece" });
const CARTAS_OP09 = catalogo({
  singles: [OP("Shanks Inventado", "OP09", "OP09-004"), OP("Luffy Inventado", "OP09", "OP09-061")],
  sealed: [selado("Booster Box One Piece OP18 Inventada", { game: "onepiece", gameLabel: "One Piece" })],
});
const colecao = (cat, term) => {
  const result = searchCatalog(cat, term);
  return result.total === 0 && result.soldOut.length === 0 ? missingSealedNoResults(cat, term, result) : "achou";
};

test("G1375.1 \"op09 booster box\" dá o aviso da OP09, como \"caixa op09\"", () => {
  for (const term of [
    "op09 booster box",
    "OP09 Booster Box",
    "booster box op09",
    "op-09 booster box",
    "op 09 booster box",
    "selado op09 booster box",
    "caixa op09",
  ]) {
    assert.deepEqual(colecao(CARTAS_OP09, term), { code: "OP09", hasCards: true }, term);
  }
});

test("G1375.2 com outra palavra que não é de selado, fica a tela de sempre", () => {
  for (const term of ["op09 booster box japonesa", "op09 booster box shanks", "op09 op10 booster", "booster box riftbound"]) {
    const r = colecao(CARTAS_OP09, term);
    assert.ok(r === undefined || r === "achou", `${term}: ${JSON.stringify(r)}`);
  }
  // A sigla sozinha segue achando as cartas.
  assert.equal(searchCatalog(CARTAS_OP09, "op09").singles.length, 2);
});
