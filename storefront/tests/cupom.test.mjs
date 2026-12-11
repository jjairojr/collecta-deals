import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { promoDiscountCents, promoFrom, promoLabel } = await import("../lib/coupons.ts");

// O que o servidor responde em /api/promos/check.
const valor = { code: "VALE25", kind: "fixed", percentBps: 0, valueCents: 2500, minItemsCents: 0 };
const porcento = { code: "BEMVINDO", kind: "percent", percentBps: 500, valueCents: 0, minItemsCents: 0 };
const texto = (p) => promoLabel(p).replace(/\u00a0/g, " ");

test("cupom em R$: a tela mostra e desconta o valor, sem passar dos itens", () => {
  const p = promoFrom(valor);
  assert.equal(promoDiscountCents(20000, p), 2500);
  assert.equal(promoDiscountCents(1500, p), 1500);
  assert.equal(texto(p), "R$ 25,00 nos itens");
});

test("cupom em porcentagem continua igual", () => {
  const p = promoFrom(porcento);
  assert.equal(promoDiscountCents(20000, p), 1000);
  assert.equal(promoDiscountCents(9999, p), 499);
  assert.equal(texto(p), "5% nos itens");
  assert.equal(texto(promoFrom({ ...porcento, percentBps: 1250 })), "12.5% nos itens");
});

test("resposta sem desconto não vira cupom", () => {
  assert.equal(promoFrom({}), null);
  assert.equal(promoFrom({ ...valor, valueCents: 0 }), null);
  assert.equal(promoFrom({ ...porcento, percentBps: 0 }), null);
  assert.equal(promoFrom({ ...porcento, code: "" }), null);
});
