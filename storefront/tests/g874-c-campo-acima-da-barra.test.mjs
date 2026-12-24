import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G874 (c): com um campo em foco, a barra de baixo não cobre o campo, e o toque numa
// opção com o teclado aberto no Android não se perde.

const { isTextField, fieldScroll, FIELD_GAP } = await import("../lib/keyboard-lift.ts");
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const view = read("components/checkout/CheckoutView.tsx");
const effect = view.slice(view.indexOf("const place = () =>"), view.indexOf("// Lote 256 (G789)"));

test("campo de texto: input de texto, CEP, e-mail, telefone, número e área de texto", () => {
  for (const type of [undefined, "text", "email", "tel", "number", "search", "url", "password", "TEXT"]) {
    assert.equal(isTextField({ tagName: "INPUT", type }), true, String(type));
  }
  assert.equal(isTextField({ tagName: "TEXTAREA" }), true);
  assert.equal(isTextField({ tagName: "DIV", isContentEditable: true }), true);
});

test("não é campo de texto: botão, opção, caixa de marcar, lista e o resto", () => {
  for (const type of ["button", "submit", "reset", "checkbox", "radio", "range", "color", "file", "image", "hidden"]) {
    assert.equal(isTextField({ tagName: "INPUT", type }), false, type);
  }
  for (const tagName of ["BUTTON", "SELECT", "A", "DIV", "LABEL"]) {
    assert.equal(isTextField({ tagName }), false, tagName);
  }
  assert.equal(isTextField(null), false);
  assert.equal(isTextField(undefined), false);
  assert.equal(isTextField({}), false);
});

test("rola só o que a barra cobre, com folga, e nunca esconde o topo do campo", () => {
  // Barra de 84 px acima do teclado: topo em 330. Campo de 44 px.
  assert.equal(fieldScroll({ top: 200, bottom: 244 }, 330), 0);
  assert.equal(fieldScroll({ top: 278, bottom: 322 }, 330), 0);
  assert.equal(fieldScroll({ top: 300, bottom: 344 }, 330), 14 + FIELD_GAP);
  // Campo todo debaixo da barra.
  assert.equal(fieldScroll({ top: 360, bottom: 404 }, 330), 74 + FIELD_GAP);
  // Pouco espaço acima: para quando o topo do campo chega ao topo do que se vê.
  assert.equal(fieldScroll({ top: 70, bottom: 400 }, 330, 40), 70 - 40 - FIELD_GAP);
  assert.equal(fieldScroll({ top: 40, bottom: 400 }, 330, 40), 0);
});

test("no foco, só campo de texto sobe a barra (toque perdido no Android)", () => {
  assert.match(effect, /const onFocus = \(e: FocusEvent\) => \{\s*if \(!isTextField\(e\.target as HTMLElement \| null\)\) \{\s*return;\s*\}\s*place\(\);/);
  assert.match(effect, /document\.addEventListener\("focusin", onFocus\);/);
  assert.match(effect, /document\.removeEventListener\("focusin", onFocus\);/);
  assert.doesNotMatch(effect, /addEventListener\("focusin", place\)/);
});

test("com o teclado assentado, o campo em foco sobe acima da barra; a rolagem da pessoa fica", () => {
  assert.match(effect, /const dy = fieldScroll\(field\.getBoundingClientRect\(\), bar\.top, vv\.offsetTop\);/);
  assert.match(effect, /if \(dy > 0\) \{\s*window\.scrollBy\(0, dy\);/);
  // Sem barra na tela (computador, ou antes de escolher a entrega) não faz nada.
  assert.match(effect, /if \(!bar \|\| bar\.height === 0 \|\| !\(field instanceof HTMLElement\) \|\| !isTextField\(field\)\) \{\s*return;/);
  // Roda na abertura do teclado e na troca de campo, nunca na rolagem.
  assert.match(effect, /vv\.addEventListener\("resize", onResize\);/);
  assert.match(effect, /vv\.addEventListener\("scroll", place\);/);
  assert.match(effect, /const onResize = \(\) => \{\s*place\(\);\s*soon\(\);/);
  assert.match(effect, /window\.clearTimeout\(settle\);\s*vv\.removeEventListener/);
});

test("G659 continua: com o CEP em uso a barra não sobe", () => {
  assert.match(effect, /const up = cepFocused\(\) \? 0 : keyboardLift\(window\.innerHeight, vv\);/);
});
