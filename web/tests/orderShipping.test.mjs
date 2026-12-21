import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const {
  cleanTracking,
  goesIn,
  halfway,
  leftBehind,
  riderLabel,
  ridersOf,
  ridersToMark,
  togetherTitle,
  trackingDoubt,
} = await vite.ssrLoadModule("/src/orderShipping.ts");

const order = (number, more = {}) => ({
  id: `o${number}`,
  number,
  status: "paid",
  shipping: { serviceID: 1, serviceName: "PAC", company: "Correios" },
  lines: [{ sku: "a", qty: 1 }],
  buyer: { name: "Gina Exemplo" },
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

test("marcar entregue leva junto quem foi na caixa", () => {
  const sent = { status: "shipped" };
  const base = order(4, { ...sent, trackingCode: "AA123456789BR" });
  const all = [
    base,
    join(5, 4, sent),
    join(6, 5, { ...sent, trackingCode: "aa 123 456 789 br" }),
    join(7, 4, { ...sent, trackingCode: "BB123456789BR" }),
    join(8, 4),
    join(9, 4, { status: "delivered" }),
    join(10, 4, { status: "refunded" }),
  ];
  assert.deepEqual(numbers(ridersToMark(base, "delivered", all)), [5, 6]);
  assert.deepEqual(ridersToMark(base, "shipped", all), []);
  assert.deepEqual(ridersToMark({ ...base, status: "delivered" }, "shipped", all), []);
  assert.equal(togetherTitle([5], true), "O #5 foi no mesmo pacote. Marcar os dois?");
  assert.equal(togetherTitle([5, 6], true), "#5 e #6 foram no mesmo pacote. Marcar os 3?");
});

test("base ainda na loja: enviado pergunta por quem está pago; entregue, também por quem já saiu", () => {
  const all = [order(4), join(5, 4), join(6, 4, { status: "shipped" }), join(7, 4, { status: "pending" })];
  assert.deepEqual(numbers(ridersToMark(all[0], "shipped", all)), [5]);
  assert.deepEqual(numbers(ridersToMark(all[0], "delivered", all)), [5, 6]);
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

test("o junto diz em que caixa vai, até ela sair ou ele ser marcado", () => {
  const all = [order(2), join(3, 2), join(4, 3), join(5, 2, { status: "pending" }), join(6, 2, { status: "shipped" })];
  assert.deepEqual(all.map((o) => goesIn(o, all)), [null, "Vai na caixa do #2", "Vai na caixa do #2", "Vai na caixa do #2", null]);
  const gone = [order(2, { status: "shipped" }), ...all.slice(1)];
  assert.deepEqual(gone.map((o) => goesIn(o, gone)), [null, null, null, null, null]);
  assert.equal(goesIn(join(9, 1), [join(9, 1)]), null);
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

const marking = (code) => ({ status: "shipped", trackingCode: code });

test("rastreio: vazio pergunta no envio; fora do formato só nos Correios", () => {
  const o = order(1);
  assert.equal(trackingDoubt(o, marking(""), [o]).title, "Enviar sem rastreio?");
  assert.equal(trackingDoubt(o, { status: "shipped" }, [o]).title, "Enviar sem rastreio?");
  assert.equal(trackingDoubt(o, marking("AA123456789BR"), [o]), null);
  const wrong = trackingDoubt(o, marking("errado 123"), [o]);
  assert.equal(wrong.title, "Confira o código. Gravar assim?");
  assert.deepEqual(wrong.reasons, ["“errado 123” não tem o formato dos Correios, que é como AA123456789BR."]);
  const jadlog = order(2, { shipping: { serviceID: 3, serviceName: ".Package", company: "Jadlog" } });
  assert.equal(trackingDoubt(jadlog, marking("12345678901234"), [jadlog]), null);
  assert.equal(trackingDoubt(jadlog, marking(""), [jadlog]).title, "Enviar sem rastreio?");
});

test("rastreio repetido diz em qual pedido está, em qualquer transportadora", () => {
  const jadlog = { serviceID: 3, serviceName: ".Package", company: "Jadlog" };
  const o = order(2, { shipping: jadlog });
  const all = [o, order(7, { status: "shipped", trackingCode: "ABC 123" }), order(5, { trackingCode: "" })];
  assert.deepEqual(trackingDoubt(o, marking("abc123"), all).reasons, ["O pedido #7, de Gina Exemplo, já usa este código."]);
});

test("rastreio da caixa: o junto com o mesmo código não é repetido; pedido separado é", () => {
  const code = "AA123456789BR";
  const base = order(8);
  const juntos = [join(10, 8, { trackingCode: code }), join(12, 10, { status: "shipped", trackingCode: "aa 123 456 789 br" })];
  assert.equal(trackingDoubt(base, marking(code), [base, ...juntos]), null);
  // Dois pedidos sem relação com o mesmo código continuam avisando.
  const outro = order(9, { status: "shipped", trackingCode: code });
  assert.deepEqual(trackingDoubt(base, marking(code), [base, outro]).reasons, ["O pedido #9, de Gina Exemplo, já usa este código."]);
  // Com junto e separado no mesmo código, só o separado aparece.
  assert.deepEqual(trackingDoubt(base, marking(code), [base, ...juntos, outro]).reasons, [
    "O pedido #9, de Gina Exemplo, já usa este código.",
  ]);
  // Junto de outra caixa com o mesmo código também avisa.
  const outraCaixa = [order(20), join(21, 20, { trackingCode: code })];
  assert.deepEqual(trackingDoubt(base, marking(code), [base, ...outraCaixa]).reasons, [
    "O pedido #21, de Gina Exemplo, já usa este código.",
  ]);
});

test("código dos Correios com espaço ou minúscula é gravado limpo; os outros, como foram digitados", () => {
  const all = [order(1), order(7, { status: "shipped", trackingCode: "AA123456785BR" })];
  assert.equal(cleanTracking(" aa 123 456 785 br "), "AA123456785BR");
  assert.equal(trackingDoubt(all[0], marking(cleanTracking("aa 123 456 789 br")), all), null);
  assert.deepEqual(trackingDoubt(all[0], marking(cleanTracking("aa 123 456 785 br")), all).reasons, [
    "O pedido #7, de Gina Exemplo, já usa este código.",
  ]);
  for (const typed of ["errado 123", "1234 5678 901234", "jad 12ab", "aa12345678br", "aa 123 456 785"]) {
    assert.equal(cleanTracking(` ${typed} `), typed);
  }
  assert.equal(cleanTracking("  "), "");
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

test("junto marcado como enviado e base desfeito sem sair: avisa para conferir", () => {
  const never = "0001-01-01T00:00:00Z";
  const sent = "2026-12-11T12:00:00Z";
  const rider = join(5, 4, { status: "shipped" });
  const notice = (status, more = {}) =>
    leftBehind(rider, [order(4, { status, shippedAt: never, deliveredAt: never, ...more }), rider]);
  assert.equal(notice("cancelled"), "O #4 foi cancelado: confira se os itens do #5 saíram");
  assert.equal(notice("refunded"), "O #4 foi reembolsado: confira se os itens do #5 saíram");
  assert.equal(notice("refunded", { shippedAt: sent }), null);
  assert.equal(notice("refunded", { deliveredAt: sent }), null);
  assert.equal(notice("paid"), null);
  assert.equal(notice("shipped", { shippedAt: sent }), null);
  assert.equal(leftBehind(join(5, 4, { status: "delivered" }), [order(4, { status: "refunded" })]), null);
});

test("diz o que gravou e o que falta quando para no meio", () => {
  const drop = "A conexão caiu.";
  assert.equal(
    halfway("shipped", [5], [4], drop).message,
    "Marcado como enviado: #5. Falta: #4. A conexão caiu. Tente de novo: só grava o que falta.",
  );
  assert.equal(
    halfway("delivered", [10], [12, 9], "Falta estoque").message,
    "Marcado como entregue: #10. Falta: #12 e #9. Falta estoque. Tente de novo: só grava o que falta.",
  );
  assert.equal(
    halfway("shipped", [], [5, 4], "").message,
    "Falta: #5 e #4. Tente de novo: só grava o que falta.",
  );
});
