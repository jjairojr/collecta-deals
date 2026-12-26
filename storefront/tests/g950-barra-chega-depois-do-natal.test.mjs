import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G950 (L1 da Designer, review/design.md, "Rodada (22/12 ~02h50)"). No celular, a barra fixa
// do selado troca o nome cortado do produto por "Correio: após o Natal" enquanto christmasMail
// valer (até 24/12). Kit, pré-venda, produto com aviso (barTitle) e a barra de esgotado ficam
// como antes. Em 25/12 christmasMail vira falso e o nome volta.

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

const { default: BuyBar } = await import("../components/product/BuyBar.tsx");
const { beforeChristmas } = await import("../lib/christmas.ts");
const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement } = await import("react");

const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const pagina = ler("components/product/SealedDetailView.tsx");
const barras = pagina.match(/<BuyBar[\s\S]*?<\/BuyBar>/g);

/** O valor de prop={...} no código da barra, com as chaves equilibradas. */
function prop(fonte, nome) {
  const inicio = fonte.indexOf(`${nome}={`);
  assert.ok(inicio >= 0, `${nome} na barra`);
  let fundo = 0;
  for (let i = inicio + nome.length + 1; i < fonte.length; i++) {
    if (fonte[i] === "{") fundo++;
    if (fonte[i] === "}" && --fundo === 0) {
      return fonte.slice(inicio + nome.length + 2, i);
    }
  }
  throw new Error(`${nome} sem fim`);
}

// As duas expressões exatas da barra com ADICIONAR, rodadas como estão no código.
// G1106: barCount é a conta da quantidade (2 ou mais no seletor); com 1 é undefined.
const barra = new Function(
  "barCount",
  "christmasMail",
  "preorder",
  "kit",
  "barTitle",
  "item",
  "preorderBar",
  `return { title: (${prop(barras[1], "title")}), shipping: (${prop(barras[1], "shipping")}) };`,
);
const item = { name: "Booster coleção de 30 Anos Japonês", slug: "booster-30-anos" };
const preorderBar = (i) => `Pré-venda: envio a partir de 28/12 (${i.slug})`;
const de = ({ natal = true, preorder = false, kit, barTitle, barCount } = {}) =>
  barra(barCount, natal, preorder, kit, barTitle, item, preorderBar);

test("G950: com christmasMail, a barra diz \"Correio: após o Natal\" no lugar do nome", () => {
  assert.deepEqual(de(), { title: undefined, shipping: "Correio: após o Natal" });
});

test("G950: sem christmasMail (25/12), volta o nome e some o aviso", () => {
  assert.deepEqual(de({ natal: false }), { title: item.name, shipping: undefined });
  // A página passa a data do dia: 24/12 ainda vale, 25/12 não.
  assert.match(ler("app/selado/[slug]/page.tsx"), /christmasMail=\{beforeChristmas\(\)\}/);
  assert.equal(beforeChristmas("2026-12-22"), true);
  assert.equal(beforeChristmas("2026-12-24"), true);
  assert.equal(beforeChristmas("2026-12-25"), false);
  assert.equal(beforeChristmas("2026-12-26"), false);
});

test("G950: com kit, segue \"Kit N unidades\", com ou sem Natal", () => {
  const kit = { units: 3 };
  assert.deepEqual(de({ kit }), { title: "Kit 3 unidades", shipping: undefined });
  assert.deepEqual(de({ kit, natal: false }), { title: "Kit 3 unidades", shipping: undefined });
});

test("G950: na pré-venda, segue o texto da pré-venda, com ou sem Natal", () => {
  const pre = { title: undefined, shipping: preorderBar(item) };
  assert.deepEqual(de({ preorder: true }), pre);
  assert.deepEqual(de({ preorder: true, natal: false }), pre);
  // pré-venda com kit: o kit em cima, a data embaixo, como antes
  assert.deepEqual(de({ preorder: true, kit: { units: 2 } }), { title: "Kit 2 unidades", shipping: preorderBar(item) });
});

test("G950: produto com aviso (barTitle) segue com o aviso, com ou sem Natal", () => {
  const aviso = { title: "O preço é de 1 lata", shipping: undefined };
  assert.deepEqual(de({ barTitle: "O preço é de 1 lata" }), aviso);
  assert.deepEqual(de({ barTitle: "O preço é de 1 lata", natal: false }), aviso);
});

test("G950: a barra de esgotado não muda", () => {
  assert.equal(barras.length, 2);
  assert.match(barras[0], /^<BuyBar title=\{item\.name\} price="Esgotado">/);
  assert.doesNotMatch(barras[0], /christmasMail|Natal|shipping/);
});

test("G950: na tela, o aviso sai inteiro, na linha sem reticências, e o preço segue embaixo", () => {
  const { title, shipping } = de();
  const html = renderToStaticMarkup(
    createElement(BuyBar, { title, shipping, price: "R$ 55,90", priceNote: "no Pix" }, createElement("button", null, "ADICIONAR")),
  );
  assert.doesNotMatch(html, /truncate/, "sem a linha do nome, que corta");
  assert.match(html, /<div class="text-\[13px\] text-\[#c9c9d1\] max-\[374px\]:text-\[12px\]">Correio: após o Natal<\/div>/);
  assert.ok(html.indexOf("Correio: após o Natal") < html.indexOf("R$ 55,90"));
  assert.match(html, />ADICIONAR</);
  // fora do Natal, a mesma barra de hoje: nome cortável e nenhum aviso
  const fora = de({ natal: false });
  const antes = renderToStaticMarkup(
    createElement(BuyBar, { ...fora, price: "R$ 55,90", priceNote: "no Pix" }, createElement("button", null, "ADICIONAR")),
  );
  assert.match(antes, /<div class="truncate text-\[13px\] text-\[#c9c9d1\]">Booster coleção de 30 Anos Japonês<\/div>/);
  assert.doesNotMatch(antes, /Natal/);
});
