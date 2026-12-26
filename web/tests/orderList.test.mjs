import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
after(() => vite.close());

const { NEW_BADGES_MAX, matchesSearch, newOrders, newOrdersLine, summaryLine } = await vite.ssrLoadModule("/src/orderList.ts");

// Pedidos de exemplo (dados inventados: nomes, CEPs e horas).
const ship = (status, serviceID = 1) => ({ status, shipping: { serviceID } });
const many = (n, status, serviceID) => Array.from({ length: n }, () => ship(status, serviceID));

test("o resumo diz quantos postar e quantos retirar, os enviados e o pago", () => {
  const orders = [...many(16, "paid", 4), ...many(6, "paid", -1), ...many(3, "expired")];
  assert.equal(summaryLine(orders, "R$ 5.406,27"), "22 a enviar (16 postar, 6 retirar) · 0 enviados · R$ 5.406,27 pagos");
  assert.equal(
    summaryLine([...many(2, "paid", 1), ship("shipped"), ship("delivered")], "R$ 10,00"),
    "2 a enviar · 1 enviado · R$ 10,00 pagos",
  );
  assert.equal(summaryLine([ship("shipped"), ship("shipped")], "R$ 0,00"), "0 a enviar · 2 enviados · R$ 0,00 pagos");
});

const order = (number, name, cep, recipient) => ({
  number,
  buyer: { name },
  address: { cep, recipient },
});

test("a busca acha pelo nº do pedido, inteiro", () => {
  const o = order(12, "Rafaela Exemplo", "74000000");
  assert.equal(matchesSearch(o, "12"), true);
  assert.equal(matchesSearch(o, "#12"), true);
  assert.equal(matchesSearch(o, " # 12 "), true);
  assert.equal(matchesSearch(o, "1"), false, "o 1 não acha o 12");
  assert.equal(matchesSearch(o, "120"), false);
});

test("a busca acha pelo começo do CEP, com ou sem traço, a partir de 5 dígitos", () => {
  const o = order(3, "Bruno Exemplo", "74123456");
  assert.equal(matchesSearch(o, "74123-456"), true);
  assert.equal(matchesSearch(o, "74123"), true);
  assert.equal(matchesSearch(o, "7412"), false, "4 dígitos é nº de pedido, não CEP");
  assert.equal(matchesSearch(o, "23456"), false, "só o começo do CEP");
  assert.equal(matchesSearch(order(5, "Sem CEP", ""), "74123"), false);
});

test("a busca acha por parte do nome de quem comprou ou de quem recebe, sem acento", () => {
  const o = order(7, "Ângela Exemplo", "74000000", "João Recebedor");
  assert.equal(matchesSearch(o, "angela"), true);
  assert.equal(matchesSearch(o, "ÂNGELA ex"), true);
  assert.equal(matchesSearch(o, "joao"), true);
  assert.equal(matchesSearch(o, "rafaela"), false);
  assert.equal(matchesSearch(order(8, "Caio", "74000000"), "caio"), true, "sem quem recebe");
});

// G1259: o pedido inventado da prova do Explorer (screens/explorer-painel-2612/prova2.txt).
const full = {
  number: 1234,
  buyer: { name: "Cliente Exemplo" },
  address: { cep: "74120000", recipient: "" },
  lines: [{ name: "Kit 6 Boosters Coleção Exemplo" }, { name: "Booster Avulso Exemplo" }],
  trackingCode: "AA123456789BR",
  notes: "Retira no sábado",
};

test("G1259: a busca de Pedidos acha pelo produto, palavra por palavra", () => {
  assert.equal(matchesSearch(full, "kit 6"), true);
  assert.equal(matchesSearch(full, "booster"), true);
  assert.equal(matchesSearch(full, "colecao kit"), true, "sem acento e em qualquer ordem");
  assert.equal(matchesSearch(full, "kit 10"), false);
});

test("G1259: a busca de Pedidos acha pelo rastreio e pela nota", () => {
  assert.equal(matchesSearch(full, "AA123456789BR"), true);
  assert.equal(matchesSearch(full, "aa123456789br"), true);
  assert.equal(matchesSearch(full, " AA123456789BR "), true, "colado com espaço");
  assert.equal(matchesSearch(full, "BB123456789BR"), false);
  assert.equal(matchesSearch(full, "sabado"), true);
});

test("G1259: nº e CEP seguem como antes no pedido completo", () => {
  assert.equal(matchesSearch(full, "1234"), true);
  assert.equal(matchesSearch(full, "#1234"), true);
  assert.equal(matchesSearch(full, "74120"), true);
  assert.equal(matchesSearch(full, "6"), false, "só número é nº do pedido, não produto");
  assert.equal(matchesSearch(full, "cliente"), true);
});

test("busca vazia mostra todos", () => {
  assert.equal(matchesSearch(order(1, "A", ""), ""), true);
  assert.equal(matchesSearch(order(1, "A", ""), "   "), true);
  assert.equal(matchesSearch(order(1, "A", ""), "#"), true);
});

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse("2026-12-26T11:30:00Z"); // sáb 26/12, 08h30 em Brasília
const paid = (id, hoursAgo, status = "paid") => ({ id, status, paidAt: new Date(NOW - hoursAgo * HOUR).toISOString() });

test("Novo: pago depois da última vez que a lista foi vista", () => {
  const since = NOW - 2 * HOUR;
  const fresh = newOrders([paid("a", 1), paid("b", 3), paid("c", 0.5, "shipped")], since, NOW);
  assert.deepEqual([...fresh.ids], ["a"]);
  assert.equal(fresh.badges, true);
});

test("Novo: nunca mais de 12 h, mesmo sem a lista ter sido vista", () => {
  const fresh = newOrders([paid("hoje", 1), paid("ontem", 11), paid("dia-22", 4 * 24)], 0, NOW);
  assert.deepEqual([...fresh.ids].sort(), ["hoje", "ontem"]);
  assert.equal(fresh.from, NOW - 12 * HOUR);
  assert.equal(newOrders([paid("x", 12.5)], 0, NOW).ids.size, 0);
  assert.equal(newOrders([{ id: "y", status: "paid", paidAt: "" }], 0, NOW).ids.size, 0);
});

test("Novo: com mais de 5, um aviso só no lugar do selo", () => {
  const five = Array.from({ length: NEW_BADGES_MAX }, (_, i) => paid(`p${i}`, 1));
  assert.equal(newOrders(five, 0, NOW).badges, true);
  assert.equal(newOrders([...five, paid("p6", 1)], 0, NOW).badges, false);
});

test("o aviso diz quantos e desde quando, na hora de Brasília", () => {
  assert.equal(newOrdersLine(6, Date.parse("2026-12-26T10:00:00Z"), NOW), "6 pedidos novos desde 07h00");
  assert.equal(newOrdersLine(8, Date.parse("2026-12-26T00:30:00Z"), NOW), "8 pedidos novos desde ontem, 21h30");
  assert.equal(newOrdersLine(1, Date.parse("2026-12-26T10:05:00Z"), NOW), "1 pedido novo desde 07h05");
});

const page = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");

test("a tela usa o resumo, a busca, o menu do token e o Novo de 12 h", () => {
  assert.match(page, /placeholder="Buscar nº, nome, CEP, produto ou rastreio"/);
  assert.match(page, /text-base sm:w-60 sm:flex-none sm:text-sm/, "16 px no celular, 240 px no computador");
  assert.match(page, /matchesSearch\(o, query\)/);
  assert.match(page, /summaryLine\(orders,/);
  assert.match(page, /filter !== "all" \?/, "os cartões ficam só em Todos");
  assert.match(page, /<Menu\b[\s\S]*?Trocar token/);
  assert.doesNotMatch(page, /> trocar token</, "o link solto saiu do cabeçalho");
  assert.match(page, /fresh=\{fresh\.badges && fresh\.ids\.has\(o\.id\)\}/);
  assert.doesNotMatch(app, /Pedidos pagos pelo site —/, "sem o subtítulo com travessão");
});
