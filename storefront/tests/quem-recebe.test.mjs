import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { otherRecipient } = await import("../lib/checkout.ts");

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("quem recebe: vazio e o mesmo nome de quem compra contam como vazio", () => {
  assert.equal(otherRecipient("", "João Exemplo"), "");
  assert.equal(otherRecipient("   ", "João Exemplo"), "");
  assert.equal(otherRecipient("  joão   EXEMPLO ", "João Exemplo"), "");
  assert.equal(otherRecipient("  Maria   Exemplo ", "João Exemplo"), "Maria Exemplo");
  // O campo vem antes de "Seus dados": o nome de quem compra ainda pode estar vazio.
  assert.equal(otherRecipient("Maria Exemplo", ""), "Maria Exemplo");
});

test("quem recebe só vai no pedido, nunca na medição", () => {
  const view = read("components/checkout/CheckoutView.tsx");
  const uses = view.split("\n").filter((l) => /\brecipient\b/.test(l) && !l.includes('name="recipient"'));
  assert.ok(uses.some((l) => l.includes("{ ...address, cep: cepDigits, recipient } : EMPTY_ADDRESS")));
  assert.ok(uses.every((l) => !/track|gtag|fbq/i.test(l)));
  assert.doesNotMatch(read("lib/analytics.ts"), /recipient/i);
});
