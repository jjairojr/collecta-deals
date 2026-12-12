import "./hooks.mjs";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 113: a confirmação do banco (3DS) não se perde ao recarregar ou ao ir ao pedido.
const aba = new Map();
globalThis.sessionStorage = {
  getItem: (k) => aba.get(k) ?? null,
  setItem: (k, v) => aba.set(k, v),
  removeItem: (k) => aba.delete(k),
};
const { CHALLENGE_MS, bankWaiting, clearChallenge, markChallengeConfirmed, rememberChallenge } = await import("../lib/bank-challenge.ts");
const le = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const pedido = le("../components/checkout/OrderStatusView.tsx");
const painel = le("../components/checkout/CardPaymentPanel.tsx");
const A = "0123456789abcdef";
const t0 = 1_800_000_000_000;

beforeEach(() => aba.clear());

test("o prazo é o do Mercado Pago: cerca de 5 minutos", () => {
  assert.equal(CHALLENGE_MS, 5 * 60 * 1000);
});

test("recarregar no meio: a aba lembra que o banco espera, dentro do prazo", () => {
  rememberChallenge(A, t0);
  assert.deepEqual(bankWaiting(A, t0 + 60_000), { at: t0 });
  assert.deepEqual(bankWaiting(A, t0 + CHALLENGE_MS - 1), { at: t0 });
  assert.equal(bankWaiting("fedcba9876543210", t0), null, "outro pedido, nada");
});

test("só a hora e o toque ficam guardados: nada do cartão nem da confirmação", () => {
  rememberChallenge(A, t0);
  markChallengeConfirmed(A);
  assert.deepEqual(JSON.parse(aba.get("collecta.bank-challenge." + A)), { at: t0, confirmed: true });
  assert.doesNotMatch(le("../lib/bank-challenge.ts"), /localStorage\.|creq:|token:|url:/);
});

test("'Já confirmei' antes da hora: a tela muda e não volta a pedir ao recarregar", () => {
  rememberChallenge(A, t0);
  markChallengeConfirmed(A);
  assert.deepEqual(bankWaiting(A, t0 + 1000), { at: t0, confirmed: true });
  markChallengeConfirmed("fedcba9876543210");
  assert.equal(aba.has("collecta.bank-challenge.fedcba9876543210"), false, "sem confirmação, o toque não cria uma");
});

test("prazo vencido: nada guardado vale, e a página volta à tela de hoje", () => {
  rememberChallenge(A, t0);
  assert.equal(bankWaiting(A, t0 + CHALLENGE_MS), null);
  assert.equal(bankWaiting(A, t0 - 1), null, "relógio para trás também não");
  aba.set("collecta.bank-challenge." + A, "{");
  assert.equal(bankWaiting(A, t0), null, "guardado estragado");
  clearChallenge(A);
  assert.equal(aba.size, 0);
});

test("a página só mostra o banco esperando com o pedido em aberto esperando o cartão", () => {
  assert.match(pedido, /const bank = order && confirming && order\.status === "pending" && !order\.cardReview \? bankWaiting\(order\.id\) : null;/);
  // Pago em outra aba, recusado, vencido, analisando ou fora do prazo: apaga.
  assert.match(pedido, /if \(order && !bank\) \{\s*clearChallenge\(order\.id\);/);
});

test("as telas do banco não têm pagar, tentar de novo, Mercado Pago nem pedido novo", () => {
  const tela = pedido.slice(pedido.indexOf("  if (bank) {"), pedido.indexOf("  if (confirming) {"));
  assert.match(tela, /Seu banco está esperando a sua confirmação/);
  assert.match(tela, /Ainda não recebemos a resposta do banco/);
  assert.match(tela, /Se o banco mandou uma mensagem ou um aviso no app, confirme por lá\./);
  assert.match(tela, /Se você já confirmou, espere um pouco: esta página atualiza sozinha\./);
  assert.match(tela, /<strong>Não pague de novo\.<\/strong>/);
  assert.match(tela, /role="status"/);
  assert.doesNotMatch(tela, /initPoint|PAGAR|TENTAR|Actions|carrinho|ABRIR A CONFIRMA|outro pedido|<button/);
  // A tela de depois do prazo segue a de hoje.
  assert.match(pedido, /"O cartão foi enviado, mas ainda não recebemos a resposta do Mercado Pago\."/);
});

test("no checkout: a aba guarda o começo, 'Já confirmei' tem 44px e o quadro tem as medidas do Mercado Pago", () => {
  assert.match(painel, /case "challenge":\s*rememberChallenge\(orderId\);/);
  assert.match(painel, /if \(challengeDone\(e\.data\)\) \{\s*markChallengeConfirmed\(orderId\);/);
  assert.match(painel, /onClick=\{\(\) => markChallengeConfirmed\(orderId\)\}\s*className="mt-1 inline-flex min-h-11 items-center/);
  assert.match(painel, /h-\[440px\] w-full rounded-\[10px\] bg-white min-\[981px\]:h-\[600px\] min-\[981px\]:w-\[500px\]/);
});
