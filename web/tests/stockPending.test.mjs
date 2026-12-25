import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
after(() => vite.close());
const { extraPaymentsOf } = await vite.ssrLoadModule("/src/extraPayment.ts");
const { moneyWarning } = await vite.ssrLoadModule("/src/orderRefund.ts");
const { cardConfirming } = await vite.ssrLoadModule("/src/orderWatch.ts");
const { STOCK_WAIT_RULE, stockWaitLine, stockWaitOf, stockWaits } = await vite.ssrLoadModule("/src/stockPending.ts");

const mark = { paymentID: 1, since: "2026-12-11T20:00:00Z", lastTry: "2026-12-11T20:04:00Z", tries: 3 };
const order = (over = {}) => ({
  number: 101,
  status: "pending",
  paymentMethod: "card",
  mp: { paymentID: 1, status: "approved", attempts: [{ paymentID: 1, status: "approved", amountBRL: 54.05 }] },
  stockPending: mark,
  ...over,
});

test("pago com a baixa pendente avisa com número, desde quando e tentativas", () => {
  const w = stockWaitOf(order());
  assert.equal(w.number, 101);
  assert.equal(w.tries, 3);
  assert.match(stockWaitLine(w), /^desde .*\d{2}:\d{2}.*, 3 tentativas$/);
  assert.match(stockWaitLine({ ...w, tries: 1 }), /, 1 tentativa$/);
});

test("pendente comum não avisa, e o aviso sai quando o pedido anda", () => {
  assert.equal(stockWaitOf(order({ stockPending: undefined })), null);
  for (const status of ["paid", "refunded", "failed", "oversold"]) {
    assert.equal(stockWaitOf(order({ status })), null);
  }
  assert.deepEqual(
    stockWaits([order(), order({ number: 102, stockPending: undefined }), order({ number: 103 })]).map((w) => w.number),
    [101, 103],
  );
});

test("o texto manda conferir a prateleira e não manda devolver", () => {
  assert.ok(STOCK_WAIT_RULE.includes("confira a prateleira"));
  assert.ok(STOCK_WAIT_RULE.includes("Não dê baixa à mão"));
});

test("cartão já aprovado não aparece como em confirmação", () => {
  const siteCardOpen = { key: "k", at: "2026-12-11T20:00:00Z" };
  assert.equal(cardConfirming(order({ mp: { siteCardOpen } })), false);
  assert.equal(cardConfirming(order({ mp: { siteCardOpen }, stockPending: undefined })), true);
});

test("segundo pagamento aprovado enquanto a baixa espera já aparece como a mais", () => {
  const attempts = [
    { paymentID: 1, status: "approved", amountBRL: 54.05 },
    { paymentID: 2, status: "approved", amountBRL: 54.05 },
  ];
  const twice = { mp: { paymentID: 1, status: "approved", attempts } };
  assert.deepEqual(extraPaymentsOf(order(twice)), [{ number: 101, paymentID: 2, amount: 54.05, afterCancel: false }]);
  assert.deepEqual(extraPaymentsOf(order({ ...twice, stockPending: undefined })), []);
});

test("marcar como Reembolsado lembra que o dinheiro não volta sozinho", () => {
  assert.equal(moneyWarning(order(), "refunded"), "Isto não devolve o dinheiro. Devolva no Mercado Pago, pagamento 1.");
});
