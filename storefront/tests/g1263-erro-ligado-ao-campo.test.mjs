import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1263 (Designer, 23ª volta): o erro embaixo do campo fica ligado a ele por aria-describedby.
// Antes, o leitor de tela dizia "inválido" no campo, sem o motivo. A tela não muda.
registerHooks({
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) {
      return next(url, ctx);
    }
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { default: Field } = await import("../components/checkout/Field.tsx");
const { default: UFSelect } = await import("../components/checkout/UFSelect.tsx");

const campo = (props) =>
  renderToStaticMarkup(createElement(Field, { label: "Número", name: "number", value: "", onChange() {}, ...props }));
const attr = (html, tag, name) => new RegExp(`<${tag}\\b[^>]*\\s${name}="([^"]*)"`).exec(html)?.[1];
const ids = (html) => [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);

test("com erro, o campo aponta para o texto do erro", () => {
  const html = campo({ error: "Falta o número" });
  assert.equal(attr(html, "input", "aria-describedby"), "number-erro");
  assert.equal(attr(html, "input", "aria-invalid"), "true");
  assert.match(html, /<span id="number-erro" class="mt-1 block text-\[13px\] font-semibold text-brand-soft">Falta o número<\/span>/);
});

test("com ajuda e erro, os dois são lidos, a ajuda primeiro", () => {
  const html = campo({ name: "cpf", hint: "Só para a nota fiscal.", error: "CPF não confere" });
  assert.equal(attr(html, "input", "aria-describedby"), "cpf-hint cpf-erro");
  for (const id of attr(html, "input", "aria-describedby").split(" ")) {
    assert.ok(ids(html).includes(id), `${id} existe na tela`);
  }
});

test("sem erro, fica como antes: só a ajuda, ou nada", () => {
  assert.equal(attr(campo({ hint: "Ajuda" }), "input", "aria-describedby"), "number-hint");
  const limpo = campo({});
  assert.equal(attr(limpo, "input", "aria-describedby"), undefined);
  assert.doesNotMatch(limpo, /-erro/);
});

test("a UF também liga o erro ao botão, e sem erro não aponta para nada", () => {
  const html = renderToStaticMarkup(createElement(UFSelect, { value: "", onChange() {}, error: "Escolha a UF" }));
  assert.equal(attr(html, "button", "aria-describedby"), "state-erro");
  assert.match(html, /<span id="state-erro" class="[^"]*">Escolha a UF<\/span>/);
  const limpo = renderToStaticMarkup(createElement(UFSelect, { value: "GO", onChange() {} }));
  assert.doesNotMatch(limpo, /aria-describedby|state-erro/);
});
