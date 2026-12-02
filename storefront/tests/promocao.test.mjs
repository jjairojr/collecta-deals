import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { promoOf } = await import("../lib/promo.ts");

test("ação de preço: selo e preço do painel riscado", () => {
  assert.deepEqual(promoOf({ askBRL: 55.9, wasBRL: 74.9, promo: "Promoção de Natal até 24/12" }), {
    wasPrice: 7490,
    promo: "Promoção de Natal até 24/12",
  });
});

test("sem ação, ou com o painel não acima do preço, nada de de/por", () => {
  assert.deepEqual(promoOf({ askBRL: 74.9 }), {});
  assert.deepEqual(promoOf({ askBRL: 55.9, wasBRL: 55.9, promo: "x" }), {});
  assert.deepEqual(promoOf({ askBRL: 55.9, wasBRL: 50, promo: "x" }), {});
});
