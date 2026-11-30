import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";
process.env.NEXT_PUBLIC_META_PIXEL_ID = "123";
process.env.NODE_ENV = "production";

const fb = [];
globalThis.window = { dataLayer: [], gtag() {}, fbq: (...a) => fb.push(a), __collectaMedir: true };
const a = await import("../lib/analytics.ts");
const events = () => window.dataLayer.splice(0).map((e) => [e[1], e[2]]);

test("cada etapa sai com número e nome, na ordem nova", () => {
  for (const n of [1, 2, 3, 4]) a.trackCheckoutStep(n);
  assert.deepEqual(events(), [
    ["checkout_step", { step_number: 1, step_name: "entrega" }],
    ["checkout_step", { step_number: 2, step_name: "dados" }],
    ["checkout_step", { step_number: 3, step_name: "pagamento" }],
    ["checkout_step", { step_number: 4, step_name: "revisao" }],
  ]);
});

test("erro sai só com o nome do campo ou o código, nunca com o que foi digitado", () => {
  a.trackCheckoutError(4, ["cpf", "price_changed", "529.982.247-25", "fulano@exemplo.com", "erro: CEP 01310100"]);
  const got = events();
  assert.deepEqual(got.map(([, p]) => p.error_code), ["cpf", "price_changed", "outro", "outro", "outro"]);
  for (const [name, p] of got) {
    assert.equal(name, "checkout_error");
    assert.deepEqual(Object.keys(p).sort(), ["error_code", "step_name", "step_number"]);
  }
  assert.doesNotMatch(JSON.stringify(got), /529|@|01310/);
});

test("frete: quantas opções, a mais barata e se há grátis, sem o CEP", () => {
  a.trackShippingOptions("ok", [40.01, 0, 80.82]);
  a.trackShippingOptions("erro", []);
  const [[, ok], [, err]] = events();
  assert.deepEqual(ok, { result: "ok", options: 3, cheapest: 0, free: true, currency: "BRL" });
  assert.equal(err.result, "erro");
  assert.equal(err.cheapest, undefined);
});

test("nada disso vai ao Pixel", () => {
  assert.deepEqual(fb, []);
});
