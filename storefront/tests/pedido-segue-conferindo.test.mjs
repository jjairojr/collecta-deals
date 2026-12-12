import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G408: depois de 3 minutos a página parava de conferir de vez, e o pedido pago ficava
// em "Pague com Pix" ou "Aguardando o pagamento", com VOLTAR AO PAGAMENTO.
const { nextPoll, POLL_LIMIT, POLL_MS, SLOW_POLL_MS } = await import("../lib/order-waiting.ts");
const tela = readFileSync(new URL("../components/checkout/OrderStatusView.tsx", import.meta.url), "utf8");
const plano = tela.replace(/\s+/g, " ");

test("pendente: 3 minutos de 3 em 3 s, depois de 15 em 15 s com a aba à vista", () => {
  assert.equal(POLL_LIMIT * POLL_MS, 180000);
  assert.equal(nextPoll({ status: "pending", confirming: false, early: true, visible: true }), POLL_MS);
  assert.equal(nextPoll({ status: "pending", confirming: false, early: false, visible: true }), SLOW_POLL_MS);
});

test("pendente com a aba escondida não consulta depois das rápidas; voltar à aba confere", () => {
  assert.equal(nextPoll({ status: "pending", confirming: false, early: false, visible: false }), null);
  // Nas rápidas, segue como antes.
  assert.equal(nextPoll({ status: "pending", confirming: false, early: true, visible: false }), POLL_MS);
});

test("cartão sem resposta segue sempre; pago, vencido e cancelado param", () => {
  assert.equal(nextPoll({ status: "pending", confirming: true, early: false, visible: false }), SLOW_POLL_MS);
  assert.equal(nextPoll({ status: "expired", confirming: true, early: true, visible: true }), POLL_MS);
  for (const status of ["paid", "shipped", "delivered", "expired", "cancelled", "failed", "refunded", "oversold"]) {
    assert.equal(nextPoll({ status, confirming: false, early: true, visible: true }), null, status);
  }
});

test("a consulta agendada olha a aba na hora de disparar", () => {
  assert.match(plano, /nextPoll\(\{ \.\.\.at, visible: document\.visibilityState !== "hidden" \}\) !== null/);
});

test("voltar à aba confere todo pedido pendente, não só o Pix do site", () => {
  assert.match(plano, /const waitingPay = pix\.kind !== "none" \|\| order\?\.status === "pending";/);
  assert.match(plano, /if \(!waitingPay\) \{ return; \}/);
});

test("pendente depois do limite: sem 'atualiza sozinha' e com JA PAGUEI", () => {
  const pendente = plano.slice(plano.indexOf('case "pending": {'), plano.indexOf('case "failed":'));
  assert.match(pendente, /const late = polls >= POLL_LIMIT;/);
  assert.match(pendente, /pendingText\(order\.paymentMethod, \{ late, canPay: Boolean\(order\.initPoint\) \}\)/);
  assert.match(pendente, /\{late && <AlreadyPaid /);
});
