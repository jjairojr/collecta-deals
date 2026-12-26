import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
after(() => vite.close());

const { foundElsewhere, orderItems, orderText } = await vite.ssrLoadModule("/src/stockView.ts");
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

test("G1255: o texto da compra tem o vendedor e a nota, e a data fica de fora", () => {
  const text = orderText({ date: "2026-12-20", store: "Ângela", notes: "Pix" });
  assert.match(text, /angela pix/);
  assert.doesNotMatch(text, /20\/12|2026|12-20/, "a data só casa pela busca com separador");
});

// Uma compra de 2025 com dois itens, como a do ACEITE-681: só o item 025 tem "025".
const year = [
  ...orders,
  { id: "D", date: "2025-12-03", store: "Loja Exemplo", notes: "", items: [{ ...item("Carta Antiga", false), number: "025" }, { ...item("Carta Nova", false), number: "107" }] },
];
const foundYear = (q, status) => year.filter((o) => orderItems(o, filter(q, status)) !== null).map((o) => o.id).join(",");

test("ACEITE-681: número solto não casa com a data e filtra por item, como na main", () => {
  assert.equal(foundYear("025", "all"), "D");
  assert.deepEqual(orderItems(year[3], filter("025", "all")).map((it) => it.name), ["Carta Antiga"], "só o item 025, não a compra de 2025 inteira");
  for (const q of ["12", "202", "20", "026", "2026", "2025", "03"]) {
    assert.equal(foundYear(q, "all"), "", `"${q}" não acha compra pela data`);
  }
});

test("ACEITE-681: a busca com separador acha pela data", () => {
  assert.equal(foundYear("20/12", "all"), "A");
  assert.equal(foundYear("20/12/2026", "all"), "A");
  assert.equal(foundYear("2026-12-20", "all"), "A");
  assert.equal(foundYear("03/12", "all"), "D");
  assert.equal(foundYear("3/12", "all"), "D", "dia sem zero");
  assert.equal(foundYear("03/12/2025", "all"), "D");
  assert.deepEqual(orderItems(year[3], filter("03/12", "all")).map((it) => it.name), ["Carta Antiga", "Carta Nova"], "achada pela data, vem com os itens");
  assert.equal(foundYear("0/12", "all"), "", "pedaço de data não casa");
  assert.equal(foundYear("20/12/2025", "all"), "", "o ano conta");
  assert.equal(foundYear("pix 20/12", "all"), "A", "nota e data juntas");
  assert.equal(foundYear("natal 20/12", "all"), "", "nota de outra compra");
});

test("G1256: a busca sem nada em Em estoque diz quantas há em Vendidos", () => {
  assert.equal(found("carta teste b", "holding"), "", "a lista continua vazia");
  assert.deepEqual(foundElsewhere(orders, filter("carta teste b", "holding")), { status: "sold", count: 1 });
  assert.deepEqual(foundElsewhere(orders, filter("natal", "holding")), { status: "sold", count: 1 });
  assert.deepEqual(foundElsewhere(orders, filter("carta teste a", "sold")), { status: "holding", count: 1 });
  assert.equal(foundElsewhere(orders, filter("carta teste b", "all")), null, "em Todos não há outro status");
  assert.equal(foundElsewhere(orders, filter("xyz", "holding")), null, "nada em lugar nenhum");
  assert.equal(foundElsewhere(orders, filter("", "holding")), null, "sem busca, sem nota");
});

test("G1256: a tela mostra N em Vendidos com o botão que troca o status", () => {
  const page = readFileSync(new URL("../src/components/PurchasesPage.tsx", import.meta.url), "utf8");
  assert.match(page, /foundElsewhere\(orders, filter\)/);
  assert.match(page, /`\$\{elsewhere\.count\} em \$\{statusLabels\[elsewhere\.status\]\}`/);
  assert.match(page, /onClick=\{\(\) => setStatus\(elsewhere\.status\)\}/);
  assert.doesNotMatch(page, /"ajuste a busca ou o jogo"/, "a dica fala também dos filtros");
});
