import assert from "node:assert/strict";
import test from "node:test";
import "./hooks.mjs";

const MIN = 600;
const LIMITE = 420000; // R$ 4.200,00 no Pix

const regra = await import("../lib/free-shipping.ts");

test("a regra: do mínimo até R$ 4.200,00, e um centavo acima já não vale", () => {
  const vale = (cents, min = MIN) => regra.shipsFreeByPac(min, cents);
  assert.deepEqual([59999, 60000, LIMITE, LIMITE + 1, 900000].map((c) => vale(c)), [false, true, true, false, false]);
  assert.equal(vale(LIMITE, 0), false); // sem frete grátis no servidor, nada é grátis
  assert.equal(vale(59990, 599.9), true);
  assert.deepEqual([LIMITE, LIMITE + 1].map(regra.abovePacLimit), [false, true]);
  assert.deepEqual([LIMITE, LIMITE + 1].map((c) => regra.pageShowsFreeShipping(MIN, c)), [true, false]);
  assert.equal(regra.freeShippingRange(MIN), "de R$ 600 a R$ 4.200");
});
