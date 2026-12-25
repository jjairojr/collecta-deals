import "./hooks.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

// G1120 (CEO): na página da carta, com o Pix já no mínimo do servidor, a linha embaixo do preço diz
// "FRETE GRÁTIS nesta carta, na opção mais barata ›". Abaixo do mínimo, a frase de hoje. Sem mínimo, nada.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") return next("next/link.js", ctx);
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { singleFreeShippingLine } = await import("../lib/single-free-shipping.ts");
const { default: FreeShippingLine } = await import("../components/product/FreeShippingLine.tsx");
const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement } = await import("react");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const texto = (html) => html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&");

const HOJE = "Frete grátis a partir de R$\u00a0300 (valor no Pix)";
const NOVO = "Frete grátis nesta carta, na opção mais barata";

test("casos do CEO: 299,99 com o texto de hoje; 300,00 e 419,98 com o texto novo", () => {
  assert.equal(singleFreeShippingLine(300, 29999), HOJE);
  assert.equal(singleFreeShippingLine(300, 30000), NOVO);
  assert.equal(singleFreeShippingLine(300, 41998), NOVO);
  assert.equal(singleFreeShippingLine(300, 900000), NOVO, "sem teto");
});

test("o mínimo vem do servidor: com R$ 350, a carta de R$ 300 segue com a frase de hoje", () => {
  assert.equal(singleFreeShippingLine(350, 30000), "Frete grátis a partir de R$\u00a0350 (valor no Pix)");
  assert.equal(singleFreeShippingLine(350, 34999), "Frete grátis a partir de R$\u00a0350 (valor no Pix)");
  assert.equal(singleFreeShippingLine(350, 35000), NOVO);
  assert.equal(singleFreeShippingLine(299.9, 29990), NOVO, "mínimo com centavos");
  assert.match(singleFreeShippingLine(299.9, 29989), /^Frete grátis a partir de R\$\s299,90/);
  // Nada de 300 fixo no código novo.
  assert.doesNotMatch(le("lib/single-free-shipping.ts").replace(/\/\*[\s\S]*?\*\//g, ""), /300|30000/);
});

test("mínimo 0 (ou sem regra): nenhum dos dois textos, em qualquer preço", () => {
  for (const min of [0, -1]) {
    for (const pix of [0, 29999, 30000, 41998, 900000]) {
      assert.equal(singleFreeShippingLine(min, pix), null, `${min}/${pix}`);
    }
  }
});

test("conta pelo Pix: cartão acima de R$ 300 com Pix abaixo fica com o texto de hoje", () => {
  const carta = le("components/product/SingleDetailView.tsx");
  assert.match(carta, /const freeShipping = singleFreeShippingLine\(freeShippingMinBRL, item\.price\);/);
  assert.doesNotMatch(carta, /singleFreeShippingLine\([^)]*(cardPrice|unitPriceFor)/);
  // Pix R$ 290,00 e cartão R$ 320,00: o que vai para a linha é o Pix.
  const item = { price: 29000, cardPrice: 32000 };
  assert.equal(singleFreeShippingLine(300, item.price), HOJE);
  // A linha sai no mesmo lugar, escura, uma vez só.
  assert.equal(carta.match(/<FreeShippingLine /g).length, 1);
  assert.match(carta, /\{freeShipping && <FreeShippingLine text=\{freeShipping\} tone="escuro" \/>\}/);
  // O selado não muda.
  assert.match(le("components/product/SealedDetailView.tsx"), /const freeShipping = productFreeShippingLine\(freeShippingMinBRL\);/);
});

test("na tela: FRETE GRÁTIS em caixa alta, depois 'nesta carta, na opção mais barata ›', levando a /frete", () => {
  const html = renderToStaticMarkup(createElement(FreeShippingLine, { text: singleFreeShippingLine(300, 41998), tone: "escuro" }));
  const linha = /<a[^>]*data-linha-frete[^>]*>(.*?)<\/a>/.exec(html);
  assert.ok(linha);
  assert.match(linha[0], /href="\/frete"/);
  assert.match(html, /font-extrabold uppercase text-brand-soft">Frete grátis<\/span>/);
  assert.equal(texto(linha[1]), "Frete grátis nesta carta, na opção mais barata ›");
});
