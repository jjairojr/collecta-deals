import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { searchCatalog } = await import("../lib/search.ts");

// Lote 158: da busca ao carrinho no celular. Textos do Designer em design.md,
// "Rodada (12/12): da busca ao carrinho, no celular".
const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
const GONE = { kind: "single", slug: "op16-esgotada", game: "onepiece", name: "Carta Esgotada", set: "OP16", number: "OP16-050", condition: "NM", language: "" };
const CATALOG = {
  singles: raw.singles.map((s) => ({ kind: "single", set: "", language: "", ...s })),
  sealed: raw.sealed.map((s) => ({ kind: "sealed", set: "", ...s })),
  accessories: raw.accessories.map((s) => ({ kind: "accessory", game: "acessorios", set: "", ...s })),
  soldOut: { singles: [GONE], sealed: [], accessories: [] },
};
const find = (term) => searchCatalog(CATALOG, term);
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("G505: código de carta que não temos oferece a coleção dela", () => {
  for (const [term, code, set] of [
    ["op16-001", "OP16-001", "OP16"],
    ["OP17-999", "OP17-999", "OP17"],
    ["st15-002", "ST15-002", "ST15"],
    // Colado, como sai de uma cópia, vira o código com hífen.
    ["op16001", "OP16-001", "OP16"],
  ]) {
    const r = find(term);
    assert.equal(r.total, 0, term);
    assert.deepEqual(r.missingCode, { code, set }, term);
    assert.deepEqual(r.parts, [set.toLowerCase()], term);
    // O link da coleção abre a lista dela.
    assert.ok(find(set.toLowerCase()).total > 0, set);
  }
  // A carta que temos continua abrindo a carta.
  const ace = find("op16-118");
  assert.ok(ace.singles.some((s) => s.number === "OP16-118"));
  assert.equal(ace.missingCode, undefined);
  // Carta esgotada continua na página de esgotados.
  const gone = find("op16-050");
  assert.deepEqual(gone.soldOut.map((s) => s.slug), ["op16-esgotada"]);
  assert.equal(gone.missingCode, undefined);
  // Coleção sem nada em estoque: fica como antes.
  assert.equal(find("op13-118").missingCode, undefined);
  assert.deepEqual(find("op13-118").parts, []);
  // Código de selado sem número na coleção ("dp-13") e duas palavras não mudam.
  assert.equal(find("dp-99").missingCode, undefined);
  assert.equal(find("op16 001").missingCode, undefined);
});

test("G505: a tela usa o texto do Designer, com o link da coleção", () => {
  const tela = read("components/search/NoResults.tsx");
  assert.ok(tela.includes("Não temos a {missingCode.code} agora. Veja as cartas da{\" \"}"));
  assert.ok(tela.includes("href={searchPath(missingCode.set.toLowerCase())}"));
  assert.ok(read("app/buscar/page.tsx").includes("missingCode={result.missingCode}"));
});
