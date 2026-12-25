import assert from "node:assert/strict";
import { test } from "node:test";
import { extraPayments, extraPaymentsOf, paidAfterCancelPayments, settledDraft, withSettled } from "../src/extraPayment.ts";

const first = { paymentID: 1, status: "approved", amountBRL: 54.05 };
const second = { paymentID: 2, status: "approved", amountBRL: 54.05 };
const order = (over = {}) => ({
  number: 104,
  status: "paid",
  totals: { totalBRL: 54.05 },
  notes: "pagamento duplicado 2",
  mp: { paymentID: 1, status: "approved", attempts: [first, second] },
  ...over,
});
const mp = (...attempts) => ({ paymentID: 1, status: "approved", attempts });

test("segundo pagamento aprovado avisa com o número do pedido, do pagamento e o valor", () => {
  for (const status of ["paid", "shipped", "delivered", "oversold", "refunded", "cancelled"]) {
    assert.deepEqual(extraPaymentsOf(order({ status })), [{ number: 104, paymentID: 2, amount: 54.05, afterCancel: false }], status);
  }
});

test("pagamento único, repetido pelo Mercado Pago ou com segunda tentativa recusada não avisa", () => {
  assert.deepEqual(extraPaymentsOf(order({ notes: "", mp: mp(first) })), []);
  for (const status of ["rejected", "cancelled", "pending", "in_process"]) {
    assert.deepEqual(extraPaymentsOf(order({ notes: "", mp: mp(first, { ...second, status }) })), [], status);
  }
});

test("pagou com valor diferente e depois certo: o primeiro também é dinheiro a mais", () => {
  const wrong = { paymentID: 1, status: "approved", amountBRL: 50 };
  const o = order({ notes: "valor pago 50.00 difere do total 54.05", mp: { paymentID: 2, attempts: [wrong, second] } });
  assert.deepEqual(extraPaymentsOf(o), [{ number: 104, paymentID: 1, amount: 50, afterCancel: false }]);
});

test("com pagamento falhou, ou cancelado por valor diferente, quem manda é o outro aviso", () => {
  const attempts = [{ paymentID: 1, status: "approved", amountBRL: 50 }, { ...second, status: "rejected" }];
  for (const status of ["failed", "cancelled"]) {
    const o = order({ status, notes: "valor pago 50.00 difere do total 54.05", mp: { paymentID: 2, attempts } });
    assert.deepEqual(extraPaymentsOf(o), [], status);
  }
});

test("sai quando aquele pagamento é devolvido no Mercado Pago, e só ele", () => {
  assert.deepEqual(extraPaymentsOf(order({ mp: mp(first, { ...second, status: "refunded" }) })), []);
  const wrongOne = mp({ ...first, status: "refunded" }, second);
  assert.equal(extraPaymentsOf(order({ status: "refunded", mp: wrongOne })).length, 1);
});

test("sai quando a loja marca como resolvido, sem perder as notas", () => {
  const notes = withSettled(" ligar amanhã; pagamento duplicado 2 ", 2);
  assert.equal(notes, "ligar amanhã; pagamento duplicado 2; pagamento 2 resolvido");
  assert.deepEqual(extraPaymentsOf(order({ notes })), []);
  assert.equal(withSettled("", 2), "pagamento 2 resolvido");
});

test("a nota digitada e não salva continua no campo, sem apagar a marca quando for salva", () => {
  assert.equal(settledDraft(null, "ligar amanhã", 2), null);
  assert.equal(settledDraft("ligar amanhã ", "ligar amanhã", 2), null);
  assert.equal(settledDraft("ligar hoje", "ligar amanhã", 2), "ligar hoje; pagamento 2 resolvido");
  const later = settledDraft("pagamento duplicado 2; ligar hoje", "pagamento duplicado 2", 2);
  assert.deepEqual(extraPaymentsOf(order({ notes: later })), []);
});

test("resolver um não esconde o outro, nem um número parecido", () => {
  const third = { paymentID: 22, status: "approved", amountBRL: 10 };
  const o = order({ notes: "pagamento duplicado 2; pagamento duplicado 22; pagamento 2 resolvido", mp: mp(first, second, third) });
  assert.deepEqual(extraPaymentsOf(o).map((e) => e.paymentID), [22]);
});

test("nota antiga, sem tentativa registrada, avisa uma vez e sem inventar valor", () => {
  const o = order({ notes: "pagamento duplicado 2; pagamento duplicado 2", mp: { paymentID: 1 } });
  assert.deepEqual(extraPaymentsOf(o), [{ number: 104, paymentID: 2, amount: null, afterCancel: false }]);
  assert.deepEqual(extraPayments([order({ notes: "", mp: mp(first) }), o]).length, 1);
  // A nota com o pagamento do próprio pedido não é a mais, salvo no cancelado sem ele aprovado.
  assert.deepEqual(extraPaymentsOf(order({ notes: "pagamento duplicado 1", mp: { paymentID: 1, status: "approved" } })), []);
  const pix = order({ status: "cancelled", notes: "pagamento duplicado 5001", mp: { paymentID: 5001, status: "pending" } });
  assert.deepEqual(extraPaymentsOf(pix), [{ number: 104, paymentID: 5001, amount: null, afterCancel: false }]);
});

test("cancelado pago achado na consulta (G909) aparece em Problemas até devolver ou resolver", () => {
  const note = "pago depois de cancelado: pagamento duplicado 8, R$ 512,00 em 27/11 11:20; a loja decide entre enviar e estornar";
  const paid = { paymentID: 8, status: "approved", amountBRL: 512, orderStatus: "cancelled" };
  const parked = (over = {}) => order({ status: "cancelled", notes: note, mp: { paymentID: 0, status: "", attempts: [paid] }, ...over });
  assert.deepEqual(extraPaymentsOf(parked()), [{ number: 104, paymentID: 8, amount: 512, afterCancel: true }]);
  assert.deepEqual(extraPaymentsOf(parked({ mp: { paymentID: 0, status: "", attempts: [{ ...paid, status: "refunded" }] } })), []);
  assert.deepEqual(extraPaymentsOf(parked({ notes: withSettled(note, 8) })), []);
});

test("Pix do próprio pedido pago depois de cancelado (G909) também aparece em Problemas", () => {
  const note = "pago depois de cancelado: pagamento duplicado 5001, R$ 512,00 em 27/11 11:20; a loja decide entre enviar e estornar";
  const paid = { paymentID: 5001, status: "approved", amountBRL: 512, orderStatus: "cancelled" };
  const pix = (over = {}) => order({ status: "cancelled", notes: note, mp: { paymentID: 5001, status: "pending", attempts: [paid] }, ...over });
  assert.deepEqual(extraPaymentsOf(pix()), [{ number: 104, paymentID: 5001, amount: 512, afterCancel: true }]);
  assert.deepEqual(extraPaymentsOf(pix({ mp: { paymentID: 5001, status: "pending", attempts: [{ ...paid, status: "refunded" }] } })), []);
  assert.deepEqual(extraPaymentsOf(pix({ notes: withSettled(note, 5001) })), []);
  // O pagamento aprovado antes de cancelar é do pedido: não é a mais.
  const own = { paymentID: 5001, status: "approved", attempts: [{ ...paid, orderStatus: "paid" }] };
  assert.deepEqual(extraPaymentsOf(pix({ notes: "pagamento duplicado 5001", mp: own })), []);
});

// Painel do pago depois de cancelado (G909, texto do Designer em design.md, "Rodada 21/12 noite · Problemas").
const lateNote = (id) => `pago depois de cancelado: pagamento duplicado ${id}, R$ 512,00 em 27/11 11:20; a loja decide entre enviar e estornar`;
const late = (over = {}) =>
  order({
    status: "cancelled",
    notes: lateNote(8),
    mp: { paymentID: 0, status: "", attempts: [{ paymentID: 8, status: "approved", amountBRL: 512 }] },
    ...over,
  });

test("cancelado com a nota da #420 vai para o aviso próprio, não para o de pagamento a mais", () => {
  const extra = order();
  assert.deepEqual(paidAfterCancelPayments([late(), extra]), [{ number: 104, paymentID: 8, amount: 512, afterCancel: true }]);
  assert.deepEqual(extraPayments([late(), extra]), [{ number: 104, paymentID: 2, amount: 54.05, afterCancel: false }]);
});

test("cancelado com pagamento duplicado sem a frase (nota antiga) segue como pagamento a mais", () => {
  const old = late({ notes: "pagamento duplicado 8" });
  assert.deepEqual(paidAfterCancelPayments([old]), []);
  assert.equal(extraPayments([old]).length, 1);
});

test("a frase só vale no cancelado: em outro status é pagamento a mais", () => {
  for (const status of ["paid", "shipped", "delivered", "oversold", "refunded"]) {
    assert.deepEqual(paidAfterCancelPayments([late({ status })]), [], status);
  }
});

test("nota do pagamento 80 não marca o pagamento 8", () => {
  const o = late({ notes: `${lateNote(80)}; pagamento duplicado 8` });
  assert.deepEqual(extraPaymentsOf(o).map((e) => [e.paymentID, e.afterCancel]), [[8, false], [80, true]]);
});

test("Já resolvi tira do aviso novo e de Problemas", () => {
  const o = late({ notes: withSettled(lateNote(8), 8) });
  assert.deepEqual(paidAfterCancelPayments([o]), []);
  assert.deepEqual(extraPaymentsOf(o), []);
});

test("marca antiga da baixa no cancelado (decisão do CEO de 24/12) aparece em Problemas até devolver ou resolver", () => {
  const note = "pago depois de cancelado: pagamento duplicado 7, R$ 512,00 em 27/11 11:20; a loja decide entre enviar e estornar";
  const paid = { paymentID: 7, status: "approved", amountBRL: 512, orderStatus: "pending" };
  const legacy = (over = {}) =>
    order({ status: "cancelled", notes: note, mp: { paymentID: 7, status: "approved", attempts: [paid] }, ...over });
  assert.deepEqual(extraPaymentsOf(legacy()), [{ number: 104, paymentID: 7, amount: 512, afterCancel: true }]);
  // Vai para o aviso do pago depois de cancelado, não para o de pagamento a mais.
  assert.deepEqual(paidAfterCancelPayments([legacy()]).map((e) => e.paymentID), [7]);
  assert.deepEqual(extraPayments([legacy()]), []);
  assert.deepEqual(extraPaymentsOf(legacy({ mp: { paymentID: 7, status: "approved", attempts: [{ ...paid, status: "refunded" }] } })), []);
  assert.deepEqual(extraPaymentsOf(legacy({ notes: withSettled(note, 7) })), []);
  // A nota de outro pagamento (o 71) não faz o 7 virar a mais: só o 71, da nota, aparece.
  assert.deepEqual(extraPaymentsOf(legacy({ notes: note.replace("duplicado 7,", "duplicado 71,") })), [
    { number: 104, paymentID: 71, amount: null, afterCancel: true },
  ]);
  // A nota do 71 não faz o 7, aprovado antes de cancelar, virar a mais (número inteiro).
  const own = { paymentID: 7, status: "approved", attempts: [{ ...paid, orderStatus: "paid" }] };
  assert.deepEqual(extraPaymentsOf(legacy({ notes: `${note.replace("duplicado 7,", "duplicado 71,")}; pagamento duplicado 7`, mp: own })), [
    { number: 104, paymentID: 71, amount: null, afterCancel: true },
  ]);
});
