import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
after(() => vite.close());

const { orderItems, orderText } = await vite.ssrLoadModule("/src/stockView.ts");
const { searchWords } = await vite.ssrLoadModule("/src/search.ts");

// Compras inventadas, as mesmas da prova do Explorer (screens/explorer-painel-2612/prova.txt):
// A de 20/12 com item em estoque, B de 18/12 com o item vendido, C ainda sem item.
const item = (name, realized) => ({ name, number: "001", set: "TST", game: "pokemon", gameName: "Pokémon", buyBRL: 10, realized, store: "Loja Exemplo" });
const orders = [
  { id: "A", date: "2026-12-20", store: "Loja Exemplo", notes: "veio no pix", items: [item("Carta Teste A", false)] },
  { id: "B", date: "2026-12-18", store: "Loja Exemplo", notes: "lote do natal", items: [item("Carta Teste B", true)] },
  { id: "C", date: "2026-12-22", store: "Feira São João", notes: "", items: [] },
];
const filter = (q, status) => ({ q, words: searchWords(q), game: "all", kinds: new Set(), status, transitOnly: false, noCostOnly: false });
const found = (q, status) => orders.filter((o) => orderItems(o, filter(q, status)) !== null).map((o) => o.id).join(",");

test("G1255: a busca de Compras acha pela data, nos dois formatos", () => {
  assert.equal(found("20/12", "all"), "A");
  assert.equal(found("2026-12-20", "all"), "A");
  assert.equal(found("20/12/2026", "all"), "A");
  assert.equal(found("20/12", "holding"), "A");
  assert.equal(found("18/12", "all"), "B");
});

test("G1255: a busca de Compras acha pela nota da compra, sem acento", () => {
  assert.equal(found("pix", "all"), "A");
  assert.equal(found("natal", "all"), "B");
  assert.equal(found("lote natal", "all"), "B", "palavra por palavra");
  assert.equal(found("sao joao", "all"), "C", "a compra ainda vazia também aparece");
});

test("G1255: achada pela compra, ela vem com os itens que passam nos outros filtros", () => {
  assert.deepEqual(orderItems(orders[1], filter("natal", "all")).map((it) => it.name), ["Carta Teste B"]);
  assert.deepEqual(orderItems(orders[0], filter("pix", "holding")).map((it) => it.name), ["Carta Teste A"]);
  // B tem só item vendido: em Em estoque ela continua fora, como já era pelo vendedor.
  assert.equal(orderItems(orders[1], filter("natal", "holding")), null);
  assert.equal(orderItems(orders[0], { ...filter("pix", "all"), game: "onepiece" }), null, "o jogo continua valendo");
});

test("G1255: o que já achava continua igual", () => {
  assert.equal(found("", "holding"), "A,B,C");
  assert.equal(found("exemplo", "holding"), "A");
  assert.equal(found("exemplo", "all"), "A,B");
  assert.equal(found("carta teste b", "holding"), "");
  assert.equal(found("carta teste b", "all"), "B");
  assert.equal(found("xyz", "all"), "");
});

test("G1255: o texto da compra tem a data como a tela mostra", () => {
  const text = orderText({ date: "2026-12-20", store: "Ângela", notes: "Pix" });
  assert.match(text, /20\/12/);
  assert.match(text, /2026-12-20/);
  assert.match(text, /angela pix/);
});
