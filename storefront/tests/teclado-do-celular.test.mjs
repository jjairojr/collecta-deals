import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { keyboardLift } = await import("../lib/keyboard-lift.ts");
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("barra do total: sobe só com o teclado aberto, até encostar nele", () => {
  const vv = (height, offsetTop = 0, scale = 1) => ({ height, offsetTop, scale });
  assert.equal(keyboardLift(746, vv(746)), 0);
  // A barra do navegador que some ao rolar não é teclado.
  assert.equal(keyboardLift(746, vv(664)), 0);
  assert.equal(keyboardLift(746, vv(411)), 335);
  // O iPhone empurra a página para cima para mostrar o campo.
  assert.equal(keyboardLift(746, vv(411, 60)), 275);
  assert.equal(keyboardLift(746, vv(411, 400)), 0);
  // Página ampliada pela pessoa: a barra fica onde está.
  assert.equal(keyboardLift(746, vv(373, 0, 2)), 0);
});

test("a barra do total do checkout segue o teclado, e aparelho antigo não quebra", () => {
  const view = read("components/checkout/CheckoutView.tsx");
  assert.match(view, /ref=\{payBar\}\s*className=\{`barra-fixa barra-checkout [^`]*fixed inset-x-0 bottom-0 /);
  assert.match(view, /const vv = window\.visualViewport;\s*if \(!vv\) \{\s*return;/);
});

test("G659: com o CEP em uso a barra fica embaixo, e escolher a entrega fecha o teclado", () => {
  const view = read("components/checkout/CheckoutView.tsx");
  assert.match(view, /const up = cepFocused\(\) \? 0 : keyboardLift\(window\.innerHeight, vv\);/);
  // Trocar de campo não muda o tamanho do teclado: a conta é refeita no foco (G874 c: só
  // no foco de um campo de texto).
  assert.match(view, /document\.addEventListener\("focusin", onFocus\);/);
  assert.match(view, /document\.removeEventListener\("focusin", onFocus\);/);
  // As duas escolhas: uma entrega e a retirada. Só mexe no foco quando ele está no CEP.
  assert.match(view, /leaveCEP\(\);\s*setCarrierID\(s\.serviceID\);/);
  assert.match(view, /leaveCEP\(\);\s*showLocal\("pickup"\);/);
  assert.match(view, /function leaveCEP\(\) \{\s*if \(cepFocused\(\)\) \{/);
  assert.match(view, /getAttribute\("name"\) === "cep"/);
  assert.match(view, /name="cep"/);
});
