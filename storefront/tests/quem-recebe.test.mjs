import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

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

test("Entrega: \"Quem vai receber?\" aparece uma vez, com o endereço, depois de UF", () => {
  const view = read("components/checkout/CheckoutView.tsx");
  assert.equal(view.split('name="recipient"').length - 1, 1);
  const from = view.indexOf("<StepCard step={STEP_DELIVERY}");
  const order = ['{hasCEP && mode === "ship" && !noCarrier && (', "ENDERECO DE ENTREGA", 'name="complement"', "<UFSelect", 'name="recipient"', "{joinOption && (", 'title="Seus dados"'];
  const at = order.map((text) => view.indexOf(text, from));
  assert.ok(from > 0 && at.every((n) => n > from), String(at));
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
  const field = view.slice(view.lastIndexOf("<Field", at[4]), view.indexOf("/>", at[4]));
  assert.match(field, /label="Quem vai receber\?"/);
  assert.match(field, /value=\{recipientInput\}\s+onChange=\{setRecipientInput\}/);
});

test("quem recebe tem campo próprio: nada no checkout pede \"aos cuidados de\"", () => {
  const dir = new URL("../components/checkout/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".tsx"));
  assert.ok(files.length > 3);
  assert.deepEqual(files.filter((f) => /cuidados/i.test(readFileSync(new URL(f, dir), "utf8"))), []);
});
