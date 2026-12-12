import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { MoneyInput, PriceInput, echoOf } = await vite.ssrLoadModule("/src/components/ui/money-input.tsx");
const { expenseAsk, HIGH_EXPENSE_BRL } = await vite.ssrLoadModule("/src/components/ExpensesPage.tsx");

const field = (value, props = {}) => renderToStaticMarkup(h(MoneyInput, { value, onChange: () => {}, ...props }));

test("campo de dinheiro mostra embaixo o valor lido, sem mudar a leitura", () => {
  assert.equal(echoOf("4890"), "= R$ 4.890,00");
  assert.equal(echoOf("48,90"), "= R$ 48,90");
  assert.equal(echoOf("4.890,00"), "= R$ 4.890,00");
  assert.equal(echoOf("12", "US$"), "= US$ 12,00");
  assert.match(field("4890"), />= R\$ 4\.890,00</);
  assert.match(field("4890"), /text-\[11px\][^"]*text-slate-400|text-slate-400[^"]*text-\[11px\]/);
});

test("sem valor, valor estranho ou ambíguo: nada de linha cinza", () => {
  assert.equal(echoOf(""), null);
  assert.equal(echoOf("abc"), null);
  assert.equal(echoOf("1.250"), null);
  assert.doesNotMatch(field(""), /money-note/);
  assert.match(field("1.250"), /Vale R\$ 1\.250,00/);
  assert.doesNotMatch(field("1.250"), />= R\$/);
  assert.match(field("abc"), /Não entendi/);
});

test("quem chama troca a frase ou tira a linha", () => {
  assert.match(field("890", { echo: (v) => `${v} por un.` }), />R\$ 890,00 por un\.</);
  assert.doesNotMatch(field("890", { echo: null }), /money-note/);
});

test("número guardado não ganha a linha fora da digitação", () => {
  const html = renderToStaticMarkup(h(PriceInput, { value: 34.05, onChange: () => {} }));
  assert.match(html, /value="34,05"/);
  assert.doesNotMatch(html, /money-note/);
});

test("despesa acima de R$ 1.000 pede confirmação; valor já salvo não pede de novo", () => {
  assert.equal(HIGH_EXPENSE_BRL, 1000);
  assert.equal(expenseAsk("4890"), 4890);
  assert.equal(expenseAsk("1.000,01"), 1000.01);
  assert.equal(expenseAsk("1000"), null);
  assert.equal(expenseAsk("48,90"), null);
  assert.equal(expenseAsk(""), null);
  assert.equal(expenseAsk("abc"), null);
  assert.equal(expenseAsk("1.500,00", 1500), null);
  assert.equal(expenseAsk("1.600,00", 1500), 1600);
});

test("formulário em grade guarda o lugar da linha, vazia ou não (lote 143)", () => {
  const slot = /<span class="flex min-h-\[22px\] flex-col">/;
  for (const value of ["", "4890", "1.250", "abc"]) {
    assert.match(field(value, { reserveNote: true }), slot, value);
    assert.doesNotMatch(field(value), slot, value);
  }
  assert.match(field("4890", { reserveNote: true }), /min-h-\[22px\] flex-col"><span aria-live="polite"[^>]*>= R\$ 4\.890,00</);
  assert.doesNotMatch(field("", { reserveNote: true }), /money-note/);
});
