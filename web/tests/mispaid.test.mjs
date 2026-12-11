import assert from "node:assert/strict";
import { test } from "node:test";
import { mispaidOf, mispaidOrders } from "../src/mispaid.ts";

const order = (over = {}) => ({
  number: 101,
  status: "failed",
  totals: { totalBRL: 54.05 },
  mp: { status: "approved", attempts: [{ paymentID: 1, status: "approved", amountBRL: 50 }] },
  ...over,
});

test("aprovado com valor diferente avisa com número, valor pago e total", () => {
  assert.deepEqual(mispaidOf(order()), { number: 101, paid: 50, total: 54.05 });
  assert.equal(mispaidOf(order({ mp: { attempts: [{ paymentID: 1, status: "approved", amountBRL: 60 }] } })).paid, 60);
});

test("pagamento recusado comum não avisa, nem com valor diferente", () => {
  for (const status of ["rejected", "cancelled", "pending"]) {
    assert.equal(mispaidOf(order({ mp: { status, attempts: [{ paymentID: 1, status, amountBRL: 54.05 }] } })), null);
    assert.equal(mispaidOf(order({ mp: { status, attempts: [{ paymentID: 1, status, amountBRL: 50 }] } })), null);
    assert.equal(mispaidOf(order({ mp: { status } })), null);
  }
  assert.equal(mispaidOf(order({ mp: {} })), null);
});

test("uma recusa depois do aprovado não esconde o dinheiro que entrou", () => {
  const attempts = [
    { paymentID: 1, status: "approved", amountBRL: 50 },
    { paymentID: 2, status: "rejected", amountBRL: 54.05 },
  ];
  assert.equal(mispaidOf(order({ mp: { status: "rejected", attempts } })).paid, 50);
});

test("o aviso sai quando o pedido é cancelado ou o dinheiro é devolvido", () => {
  assert.equal(mispaidOf(order({ status: "cancelled" })), null);
  assert.equal(mispaidOf(order({ status: "refunded" })), null);
  assert.equal(mispaidOf(order({ mp: { status: "refunded", attempts: [{ paymentID: 1, status: "refunded", amountBRL: 50 }] } })), null);
});

test("pedido pago normal não avisa, e diferença de menos de 1 centavo também não", () => {
  assert.equal(mispaidOf(order({ status: "paid", mp: { attempts: [{ paymentID: 1, status: "approved", amountBRL: 54.05 }] } })), null);
  assert.equal(mispaidOf(order({ mp: { attempts: [{ paymentID: 1, status: "approved", amountBRL: 54.0500001 }] } })), null);
});

test("pedido antigo, sem tentativas, lê o valor pago da observação", () => {
  const notes = "ligou ontem\nvalor pago 50.00 difere do total 54.05";
  assert.deepEqual(mispaidOf(order({ notes, mp: { status: "approved" } })), { number: 101, paid: 50, total: 54.05 });
  assert.deepEqual(mispaidOf(order({ mp: { status: "approved" } })), { number: 101, paid: null, total: 54.05 });
});

test("a lista traz só os pedidos com diferença", () => {
  assert.deepEqual(
    mispaidOrders([order(), order({ number: 102, status: "paid" }), order({ number: 103 })]).map((m) => m.number),
    [101, 103],
  );
});

test("aprovado sem valor registrado avisa, porque o servidor já recusou a conta", () => {
  assert.deepEqual(mispaidOf(order({ mp: { attempts: [{ paymentID: 1, status: "approved" }] } })), {
    number: 101,
    paid: null,
    total: 54.05,
  });
});
