import assert from "node:assert/strict";
import { test } from "node:test";
import {
  halfway,
  leftBehind,
  riderLabel,
  ridersOf,
  togetherTitle,
} from "../src/orderShipping.ts";

const order = (number, more = {}) => ({
  id: `o${number}`,
  number,
  status: "paid",
  shipping: { serviceID: 1, serviceName: "PAC", company: "Correios" },
  lines: [{ sku: "a", qty: 1 }],
  ...more,
});
const join = (number, base, more = {}) =>
  order(number, { shipping: { serviceID: -2, company: "pedido #" + base, joinOrder: base }, ...more });
const numbers = (list) => list.map((o) => o.number);

test("caso 1: o base mostra quem vai junto, menos quem foi cancelado", () => {
  const base = order(3);
  const all = [join(8, 3, { status: "shipped" }), join(7, 3, { status: "cancelled" }), join(6, 3), order(5), base];
  assert.deepEqual(numbers(ridersOf(base, all)), [6, 8]);
  assert.equal(riderLabel(all[2]), "#6 (1 item)");
  assert.deepEqual(ridersOf({ ...base, status: "shipped" }, all), []);
});

test("dois pedidos juntos, um deles junto com o outro, vão na mesma caixa", () => {
  const base = order(8);
  const all = [join(12, 10), join(10, 8), join(11, 8, { status: "pending", lines: [{ sku: "b", qty: 2 }] }), base];
  const riders = ridersOf(base, all);
  assert.deepEqual(numbers(riders), [10, 11, 12]);
  assert.equal(riderLabel(riders[1]), "#11 (2 itens, aguardando pagamento)");
  assert.equal(togetherTitle([10]), "O #10 vai no mesmo pacote. Marcar os dois?");
  assert.equal(togetherTitle([10, 12]), "#10 e #12 vão no mesmo pacote. Marcar os 3?");
});

test("o junto já marcado continua no base até o base sair", () => {
  const sent = join(5, 4, { status: "shipped", lines: [{ sku: "a", qty: 2 }] });
  const received = join(6, 4, { status: "delivered" });
  const all = [order(4), sent, received];
  assert.deepEqual(ridersOf(all[0], all).map(riderLabel), [
    "#5 (2 itens, já marcado como enviado)",
    "#6 (1 item, já marcado como entregue)",
  ]);
  for (const status of ["shipped", "delivered", "cancelled", "refunded"]) {
    assert.deepEqual(ridersOf(order(4, { status }), all), []);
  }
});

test("gravou o do meio e falhou o da ponta: o base mostra os dois e só o da ponta falta", () => {
  const all = [order(8), join(10, 8, { status: "shipped" }), join(12, 10)];
  const riders = ridersOf(all[0], all);
  assert.deepEqual(numbers(riders), [10, 12]);
  assert.deepEqual(numbers(riders.filter((o) => o.status === "paid")), [12]);
  assert.equal(leftBehind(all[2], all), null);
  const sent = [order(8, { status: "shipped" }), all[1], all[2]];
  assert.equal(leftBehind(all[2], sent), "O #8 já foi enviado: combine outro envio");
});

test("corrente que volta nela mesma não trava", () => {
  const a = join(1, 2);
  const b = join(2, 1);
  assert.deepEqual(numbers(ridersOf(a, [a, b])), [2]);
  assert.equal(leftBehind(a, [a, b]), null);
});

test("caso 2: o base já saiu e o junto, pago depois, avisa", () => {
  const all = [order(9, { status: "shipped" }), join(11, 9)];
  assert.equal(leftBehind(all[1], all), "O #9 já foi enviado: combine outro envio");
  assert.equal(leftBehind(join(11, 9, { status: "pending" }), all), "O #9 já foi enviado: combine outro envio");
  assert.equal(leftBehind(join(11, 9, { status: "shipped" }), all), null);
  assert.equal(leftBehind(join(11, 9), [order(9)]), null);
  assert.equal(leftBehind(join(11, 9), [order(9, { status: "refunded" })]), "O #9 foi reembolsado: combine outro envio");
  assert.equal(leftBehind(order(11), all), null);
});

test("diz o que gravou e o que ficou no meio do caminho", () => {
  const drop = new TypeError("Failed to fetch");
  assert.equal(
    halfway("shipped", [5], [4], drop).message,
    "Marcado como enviado: #5. Falta: #4. A conexão caiu. Tente de novo: só grava o que falta.",
  );
  assert.equal(
    halfway("delivered", [10], [12, 9], new Error("sem estoque para #12")).message,
    "Marcado como entregue: #10. Falta: #12 e #9. sem estoque para #12. Tente de novo: só grava o que falta.",
  );
  assert.equal(
    halfway("shipped", [], [5, 4], drop).message,
    "Falta: #5 e #4. A conexão caiu. Tente de novo: só grava o que falta.",
  );
});
