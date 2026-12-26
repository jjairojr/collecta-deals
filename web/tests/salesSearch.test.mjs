import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
after(() => vite.close());

const { allTimeNote, saleMatches } = await vite.ssrLoadModule("/src/ligasales.ts");
const { searchWords } = await vite.ssrLoadModule("/src/search.ts");

// Venda inventada, a mesma da prova do Explorer (screens/explorer-painel-2612/prova2.txt).
const sale = { name: "Charizard ex", number: "199/165", set: "MEW", gameName: "Pokémon", buyer: "Ângela Exemplo — Site #12" };
const finds = (q) => saleMatches(sale, searchWords(q.trim()));

test("G1260: a busca de Vendas é palavra por palavra, em qualquer ordem", () => {
  assert.equal(finds("charizard 199"), true);
  assert.equal(finds("199 charizard"), true);
  assert.equal(finds("charizard ex"), true);
  assert.equal(finds("charizard 200"), false);
});

test("G1260: a busca de Vendas não conta acento", () => {
  assert.equal(finds("angela"), true);
  assert.equal(finds("ângela"), true);
  assert.equal(finds("pokemon"), true);
  assert.equal(finds("POKÉMON"), true);
});

test("G1260: o que já achava continua achando", () => {
  assert.equal(finds(""), true, "busca vazia acha tudo");
  assert.equal(finds("charizard"), true);
  assert.equal(finds("mew"), true);
  assert.equal(finds("#12"), true, "o nº do pedido que vem no comprador");
  assert.equal(finds("blastoise"), false);
});

test("G1260: com busca, a nota conta o que o período esconde", () => {
  assert.equal(allTimeNote(0, 3), "3 em Todo o período");
  assert.equal(allTimeNote(2, 5), "5 em Todo o período");
  assert.equal(allTimeNote(2, 2), null, "nada escondido, sem nota");
  assert.equal(allTimeNote(0, 0), null);
});

test("G1260: a tela usa a busca nova e o botão de Tudo", () => {
  const page = readFileSync(new URL("../src/components/LigaSalesPage.tsx", import.meta.url), "utf8");
  assert.match(page, /saleMatches\(s, words\)/);
  assert.doesNotMatch(page, /\.toLowerCase\(\)\.includes\(q\)/, "a busca antiga saiu");
  assert.match(page, /allTimeNote\(visible\.length,/);
  assert.match(page, /onClick=\{\(\) => setPeriod\(0\)\}/);
});
