import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { byPostDeadline, paidAge, postDeadline } from "../src/postDeadline.ts";

// G728: "A enviar" mostra primeiro quem pagou primeiro e há quanto tempo cada um pagou.
// Pedidos de exemplo, com dados inventados. Brasília é UTC-3.
const PAC = { serviceID: 1, serviceName: "PAC", company: "Correios", priceBRL: 0, deliveryDays: 5 };
const order = (number, paidAt, more = {}) => ({
  id: `o${number}`,
  number,
  status: "paid",
  shipping: PAC,
  lines: [{ sku: "a", name: "Booster", qty: 1, unitBRL: 55.9 }],
  createdAt: paidAt,
  paidAt,
  ...more,
});
const age = (paidAt, now, more) => paidAge(order(1, paidAt, more), new Date(now));

test("diz há quantos dias pagou, pelo dia de Brasília", () => {
  assert.equal(age("2026-12-22T08:00:00-03:00", "2026-12-22T23:59:00-03:00"), "Pago hoje");
  // 23h30 em Brasília já é o dia seguinte em UTC: ainda é hoje.
  assert.equal(age("2026-12-22T23:30:00-03:00", "2026-12-22T23:50:00-03:00"), "Pago hoje");
  assert.equal(age("2026-12-21T23:30:00-03:00", "2026-12-22T00:10:00-03:00"), "Pago há 1 dia");
  assert.equal(age("2026-12-18T10:00:00-03:00", "2026-12-22T09:00:00-03:00"), "Pago há 4 dias");
  assert.equal(age("2026-12-31T23:00:00-03:00", "2027-01-02T08:00:00-03:00"), "Pago há 2 dias");
  // Relógio do computador atrasado: o pagamento parece de amanhã e conta como hoje.
  assert.equal(age("2026-12-23T00:30:00-03:00", "2026-12-22T23:50:00-03:00"), "Pago hoje");
});

test("a hora em UTC conta pelo dia de Brasília, não pela data escrita no texto", () => {
  // 02h30 UTC de 23/12 é 23h30 de 22/12 em Brasília: pagou hoje.
  assert.equal(age("2026-12-23T02:30:00Z", "2026-12-22T23:50:00-03:00"), "Pago hoje");
  // 01h00 UTC de 22/12 é 22h00 de 21/12 em Brasília: pagou ontem. O texto diz dia 22.
  assert.equal(age("2026-12-22T01:00:00Z", "2026-12-22T10:00:00-03:00"), "Pago há 1 dia");
  // 02h00 UTC de 19/12 é 23h00 de 18/12 em Brasília: 4 dias até 22/12, não 3.
  assert.equal(age("2026-12-19T02:00:00Z", "2026-12-22T09:00:00-03:00"), "Pago há 4 dias");
});

test("só no pedido pago pelo correio com a hora do pagamento", () => {
  const now = "2026-12-22T09:00:00-03:00";
  const paidAt = "2026-12-18T10:00:00-03:00";
  for (const status of ["pending", "shipped", "delivered", "cancelled", "refunded"]) {
    assert.equal(age(paidAt, now, { status }), "", status);
  }
  // A retirada já mostra "Retirada · há N dias".
  assert.equal(age(paidAt, now, { shipping: { ...PAC, serviceID: -1 } }), "");
  assert.equal(age("0001-01-01T00:00:00Z", now), "");
  assert.equal(age("", now), "");
  // O que vai junto de outro pedido também espera para sair.
  assert.equal(age(paidAt, now, { shipping: { ...PAC, serviceID: -2 } }), "Pago há 4 dias");
});

test("a ordem de A enviar vai de quem pagou há mais tempo para o mais recente", () => {
  const list = [
    order(5, "2026-12-21T15:00:00-03:00"),
    order(2, "2026-12-18T09:00:00-03:00"),
    // Sexta e sábado postam até a mesma terça: no mesmo prazo, quem pagou antes.
    order(4, "2026-12-19T10:00:00-03:00"),
    order(3, "2026-12-18T20:00:00-03:00"),
    order(6, "2026-12-22T08:00:00-03:00"),
    order(1, "2026-12-17T11:00:00-03:00"),
  ];
  assert.deepEqual(
    byPostDeadline(list).map((o) => o.number),
    [1, 2, 3, 4, 5, 6],
  );
});

test("o atrasado segue o prazo do site, 2 dias úteis, não o 1 dia útil antigo", () => {
  // Pago seg 21/12: posta até qua 23/12.
  const o = order(1, "2026-12-21T10:00:00-03:00");
  assert.equal(postDeadline(o, new Date("2026-12-23T18:00:00-03:00")).late, false);
  assert.equal(postDeadline(o, new Date("2026-12-24T08:00:00-03:00")).late, true);
});

const page = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");

test("a tela mostra o tempo embaixo da data do pedido, amarelo só com o pedido atrasado", () => {
  assert.match(page, /const age = paidAge\(order, new Date\(\)\);/);
  const cell = page.slice(page.indexOf("{fullStamp(order.createdAt)}"), page.indexOf("</TableCell>", page.indexOf("{fullStamp(order.createdAt)}")));
  assert.match(cell, /\{age && \(/);
  assert.match(cell, /deadline\?\.late \? "text-amber-300" : "text-slate-400"/);
  assert.match(cell, />\{age\}</);
});
