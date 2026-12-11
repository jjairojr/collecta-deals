import assert from "node:assert/strict";
import { test } from "node:test";
import { extraPayments, extraPaymentsOf, settledDraft, withSettled } from "../src/extraPayment.ts";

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
    assert.deepEqual(extraPaymentsOf(order({ status })), [{ number: 104, paymentID: 2, amount: 54.05 }], status);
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
  assert.deepEqual(extraPaymentsOf(o), [{ number: 104, paymentID: 1, amount: 50 }]);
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
  assert.deepEqual(extraPaymentsOf(o), [{ number: 104, paymentID: 2, amount: null }]);
  assert.deepEqual(extraPayments([order({ notes: "", mp: mp(first) }), o]).length, 1);
});
