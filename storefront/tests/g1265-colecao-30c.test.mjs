import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1265: as cartas 30C e 30C-C foram para "Celebração de 30 Anos" e "Celebração de
// 30 Anos - Cartas Clássicas" (G1261). /colecao/30c-c dava 404 e /colecao/30c caía
// numa lista genérica. Os dois vão com 308 para a coleção nova, e a query vai junto.
const { setSlug } = await import("../lib/sets.ts");

const BASE = "/singles/pokemon/colecao";
const NEW_30C = `${BASE}/${setSlug("Celebração de 30 Anos")}`;
const NEW_30CC = `${BASE}/${setSlug("Celebração de 30 Anos - Cartas Clássicas")}`;
const PAIRS = [
  [`${BASE}/30c`, NEW_30C],
  [`${BASE}/30c/pagina/:n`, NEW_30C],
  [`${BASE}/30c-c`, NEW_30CC],
  [`${BASE}/30c-c/pagina/:n`, NEW_30CC],
];

async function rules() {
  const { default: config } = await import("../next.config.mjs");
  return config.redirects();
}

test("G1265.1: o destino é o endereço que o site dá às coleções novas", () => {
  assert.equal(NEW_30C, "/singles/pokemon/colecao/celebracao-de-30-anos");
  assert.equal(NEW_30CC, "/singles/pokemon/colecao/celebracao-de-30-anos-cartas-classicas");
});

test("G1265.2: 30c e 30c-c, com e sem página, têm 308 para a coleção nova", async () => {
  const list = await rules();
  for (const [from, to] of PAIRS) {
    const hits = list.filter((r) => r.source === from);
    assert.equal(hits.length, 1, from);
    const [r] = hits;
    assert.equal(r.destination, to, from);
    // 308: permanent true, sem statusCode junto.
    assert.equal(r.permanent, true, from);
    assert.equal(r.statusCode, undefined, from);
  }
});

test("G1265.3: a query não é cortada nem trocada", async () => {
  const list = await rules();
  for (const [from] of PAIRS) {
    const [r] = list.filter((x) => x.source === from);
    assert.equal(r.has, undefined, from);
    assert.equal(r.missing, undefined, from);
    assert.ok(!r.destination.includes("?"), from);
  }
});

test("G1265.4: nada sai das coleções novas nem das outras coleções", async () => {
  const list = await rules();
  assert.ok(!list.some((r) => r.source === NEW_30C || r.source.startsWith(`${NEW_30C}/`)));
  assert.ok(!list.some((r) => r.source === NEW_30CC || r.source.startsWith(`${NEW_30CC}/`)));
  // Nenhuma regra genérica de coleção: só as quatro com a sigla.
  const colecao = list.filter((r) => r.source.includes("/colecao/"));
  assert.equal(colecao.length, PAIRS.length);
  assert.ok(!list.some((r) => /\/colecao\/:|\/singles\/:jogo\/colecao/.test(r.source)));
});

test("G1265.5: as regras de antes continuam", async () => {
  const list = await rules();
  assert.ok(list.some((r) => r.source === "/jogo/:jogo" && r.destination === "/singles/:jogo"));
  assert.ok(list.some((r) => r.source === "/search" && r.destination === "/buscar"));
  assert.ok(list.some((r) => r.source === "/singles" && r.destination === "/buscar"));
  assert.ok(list.some((r) => r.source === "/selado/30th-booster-jp" && r.statusCode === 301));
});
