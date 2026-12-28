import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1451: o teto e a janela do limite de cupom sem conta (G1440), com os números da regra
// escritos aqui, e não lidos do código. Mata os mutantes S3 (teto 11) e S5 (janela de 1 min).

const { allowCouponTry, resetCouponTries } = await import("../lib/coupon-try-limit.ts");

const MIN = 60 * 1000;

test("G1451: o mesmo IP passa 10 vezes e a 11ª tentativa para", () => {
  resetCouponTries();
  const t0 = Date.parse("2026-12-28T10:00:00-03:00");
  for (let i = 1; i <= 10; i++) {
    assert.equal(allowCouponTry("203.0.113.7", t0 + i), true, `tentativa ${i}`);
  }
  assert.equal(allowCouponTry("203.0.113.7", t0 + 11), false, "11ª tentativa");
  assert.equal(allowCouponTry("203.0.113.7", t0 + 12), false, "segue parado");
  // Outro IP tem o próprio teto.
  assert.equal(allowCouponTry("203.0.113.8", t0 + 13), true);
});

test("G1451: a janela é de 10 minutos, contados da 1ª tentativa", () => {
  resetCouponTries();
  const t0 = Date.parse("2026-12-28T10:00:00-03:00");
  for (let i = 0; i < 10; i++) {
    assert.equal(allowCouponTry("203.0.113.9", t0 + i), true);
  }
  assert.equal(allowCouponTry("203.0.113.9", t0 + 1 * MIN), false, "1 min depois");
  assert.equal(allowCouponTry("203.0.113.9", t0 + 9 * MIN), false, "9 min depois");
  assert.equal(allowCouponTry("203.0.113.9", t0 + 10 * MIN - 1), false, "um instante antes dos 10 min");
  // Aos 10 min sai só a 1ª tentativa: passa uma, e a seguinte para de novo.
  assert.equal(allowCouponTry("203.0.113.9", t0 + 10 * MIN), true, "aos 10 min");
  assert.equal(allowCouponTry("203.0.113.9", t0 + 10 * MIN), false, "a vaga foi usada");
  // 11 min depois todas as 10 primeiras saíram da janela.
  resetCouponTries();
  for (let i = 0; i < 10; i++) {
    allowCouponTry("203.0.113.10", t0 + i);
  }
  assert.equal(allowCouponTry("203.0.113.10", t0 + 11 * MIN), true, "11 min depois");
});
