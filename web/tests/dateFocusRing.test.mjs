import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// G1077: no WebKit o campo de data nunca é :focus-visible, e no Chrome o ícone do
// calendário também não. O anel do campo de data vem de uma regra :focus-within.
const css = readFileSync(new URL("../src/theme.css", import.meta.url), "utf8");

const rules = () =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^}]*)\}/g)].map(([, sel, body]) => ({
    sel: sel.replace(/\s+/g, " ").trim(),
    body: body.replace(/\s+/g, " ").trim(),
  }));

const DATE_TYPES = ["date", "time", "datetime-local", "month"];

const dateRule = () => {
  const found = rules().filter((r) => /input\[type="date"\]/.test(r.sel) || /:focus-within/.test(r.sel));
  assert.equal(found.length, 1, "uma regra só para o campo de data");
  return found[0];
};

test("campo de data ganha o anel por :focus-within, sem peso (:where)", () => {
  const { sel } = dateRule();
  assert.match(sel, /^:where\([^)]*\):focus-within$/, sel);
  assert.doesNotMatch(sel, /focus-visible/, "focus-visible não pega o campo de data no WebKit");
});

test("vale para data, hora, data e hora, e mês", () => {
  const inner = dateRule().sel.match(/^:where\((.*)\):focus-within$/)[1];
  const parts = inner.split(",").map((s) => s.trim());
  assert.deepEqual(parts, DATE_TYPES.map((t) => `input[type="${t}"]`));
});

test("o anel é o mesmo dos botões: 3px, brand-soft, 2px de distância", () => {
  const { body } = dateRule();
  assert.equal(body, "outline: 3px solid var(--color-brand-soft); outline-offset: 2px;");
  const base = rules().find((r) => r.sel === ":where(a, button, input, select, textarea, [tabindex]):focus-visible");
  assert.ok(base, "a regra geral de foco continua");
  assert.equal(base.body, body, "mesmo anel da regra geral");
});

test("a regra geral de foco fica igual e a nova vem logo depois dela", () => {
  const all = rules();
  const i = all.findIndex((r) => r.sel === ":where(a, button, input, select, textarea, [tabindex]):focus-visible");
  assert.ok(i >= 0);
  assert.equal(all[i].body, "outline: 3px solid var(--color-brand-soft); outline-offset: 2px;");
  assert.deepEqual(all[i + 1], dateRule());
});

test("nenhum outro seletor muda: texto e número seguem só no :focus-visible", () => {
  for (const r of rules()) {
    if (r.sel.includes(":focus-within")) continue;
    assert.doesNotMatch(r.sel, /input\[type="(text|number)"\]/, r.sel);
  }
});
