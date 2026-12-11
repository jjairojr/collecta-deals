import assert from "node:assert/strict";
import { test } from "node:test";
import {
  halfway,
  leftBehind,
  packingLabel,
  riderLabel,
  ridersOf,
  togetherTitle,
  trackingDoubt,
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

test("caso 1: o base mostra quem vai junto, e só quem ainda não saiu", () => {
  const base = order(3);
  const all = [join(8, 3, { status: "shipped" }), join(7, 3, { status: "cancelled" }), join(6, 3), order(5), base];
  assert.deepEqual(numbers(ridersOf(base, all)), [6]);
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

test("gravou o do meio e falhou o da ponta: tentar de novo ainda inclui o da ponta", () => {
  const all = [order(8), join(10, 8, { status: "shipped" }), join(12, 10)];
  assert.deepEqual(numbers(ridersOf(all[0], all)), [12]);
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

const marking = (code) => ({ status: "shipped", trackingCode: code });

test("rastreio: vazio pergunta no envio; fora do formato só nos Correios", () => {
  const o = order(1);
  assert.equal(trackingDoubt(o, marking(""), [o]).title, "Enviar sem rastreio?");
  assert.equal(trackingDoubt(o, { status: "shipped" }, [o]).title, "Enviar sem rastreio?");
  assert.equal(trackingDoubt(o, marking("AA123456789BR"), [o]), null);
  const wrong = trackingDoubt(o, marking("errado 123"), [o]);
  assert.equal(wrong.title, "Confira o código. Gravar assim?");
  assert.deepEqual(wrong.reasons, ["“errado 123” não tem o formato dos Correios, AA123456789BR."]);
  const jadlog = order(2, { shipping: { serviceID: 3, serviceName: ".Package", company: "Jadlog" } });
  assert.equal(trackingDoubt(jadlog, marking("12345678901234"), [jadlog]), null);
  assert.equal(trackingDoubt(jadlog, marking(""), [jadlog]).title, "Enviar sem rastreio?");
});

test("rastreio repetido diz em qual pedido está, em qualquer transportadora", () => {
  const jadlog = { serviceID: 3, serviceName: ".Package", company: "Jadlog" };
  const o = order(2, { shipping: jadlog });
  const all = [o, order(7, { status: "shipped", trackingCode: "ABC 123" }), order(5, { trackingCode: "" })];
  assert.deepEqual(trackingDoubt(o, marking("abc123"), all).reasons, ["O pedido #7 já usa este código."]);
});

test("retirada e juntar não perguntam rastreio", () => {
  const pickup = order(1, { shipping: { serviceID: -1, serviceName: "Retirar em mãos", company: "Goiânia" } });
  for (const o of [pickup, join(2, 1)]) {
    assert.equal(trackingDoubt(o, marking(""), [o]), null);
  }
});

test("pedido já enviado: só um código novo pergunta", () => {
  const o = order(1, { status: "shipped", trackingCode: "errado 123" });
  assert.equal(trackingDoubt(o, { trackingCode: "errado 123" }, [o]), null);
  assert.equal(trackingDoubt(o, { status: "delivered" }, [o]), null);
  assert.equal(trackingDoubt(o, { trackingCode: "outro" }, [o]).confirm, "Gravar assim");
  assert.equal(trackingDoubt(o, { trackingCode: "AA123456789BR" }, [o]), null);
});

test("unidades e produtos no título, e o que ficou no meio do caminho", () => {
  assert.equal(packingLabel(order(1)), "1 unidade, 1 produto");
  assert.equal(packingLabel({ lines: [{ qty: 4 }, { qty: 11 }] }), "15 unidades, 2 produtos");
  assert.equal(halfway([10], [12, 9], "Sem conexão."), "Marcado: #10. Não marcado: #12 e #9. Sem conexão.");
  assert.equal(halfway([], [10, 9], "Erro."), "Não marcado: #10 e #9. Erro.");
});
