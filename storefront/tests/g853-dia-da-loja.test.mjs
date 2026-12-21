import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G853: os textos de pré-venda desenhados no servidor e de novo no navegador usam o dia
// que o servidor mandou, nunca o relógio do aparelho. Outro dia no navegador muda o texto
// e o React refaz a página (erro #418).

registerHooks({
  resolve(spec, ctx, next) {
    if (/^next\/[a-z-]+$/.test(spec) && spec !== "next/server") {
      return next(`${spec}.js`, ctx);
    }
    return next(spec, ctx);
  },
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
const { StoreDayProvider, useStoreDay } = await import("../lib/store-day.tsx");
const { default: SealedCard } = await import("../components/SealedCard.tsx");
const { PREORDER_TBD, storeToday } = await import("../lib/preorder.ts");

const src = (p) =>
  readFileSync(new URL(`../${p}`, import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

const DATED = /\b(preorderCard|preorderBadge|preorderBar|promisedDate|shipsByPromise|shipsBy)\(([^()]|\([^()]*\))*\)/g;

const item = {
  kind: "sealed",
  slug: "caixa-teste",
  name: "Caixa de teste",
  game: "pokemon",
  set: "",
  language: "",
  price: 10000,
  qty: 3,
  badge: "PRE-VENDA",
  shipsFrom: "2026-12-10",
};

function card(today) {
  return renderToStaticMarkup(createElement(StoreDayProvider, { today }, createElement(SealedCard, { item }))).replace(/<!-- -->/g, "");
}

test("o cartão usa o dia que o servidor mandou, não o do relógio", () => {
  assert.match(card("2026-12-01"), /Envio a partir de 10\/12/);
  assert.match(card("2026-12-10"), /Envio a partir de 10\/12/);
  const after = card("2026-12-11");
  assert.ok(after.includes(PREORDER_TBD), after);
  assert.doesNotMatch(after, /Envio a partir de/);
});

test("o mesmo dia dá o mesmo texto no servidor e no navegador", () => {
  assert.equal(card("2026-12-05"), card("2026-12-05"));
});

test("fora do layout não há dia: falha alto, em vez de cair no relógio", () => {
  function Probe() {
    return useStoreDay();
  }
  assert.throws(() => renderToStaticMarkup(createElement(Probe)), /StoreDayProvider/);
  assert.equal(renderToStaticMarkup(createElement(StoreDayProvider, { today: "2026-12-24" }, createElement(Probe))), "2026-12-24");
});

test("o layout passa o dia da loja, calculado no servidor, em volta de toda a página", () => {
  const layout = src("app/layout.tsx");
  assert.doesNotMatch(layout, /^\s*["']use client["']/);
  assert.match(layout, /<StoreDayProvider today=\{storeToday\(\)\}>\s*<AccountProvider>/);
  assert.match(layout, /<\/AccountProvider>\s*<\/StoreDayProvider>/);
  assert.match(storeToday(new Date("2026-12-22T02:30:00Z")), /^2026-12-21$/, "dia de São Paulo, não UTC");
});

for (const [file, calls] of [
  ["components/SealedCard.tsx", ["preorderCard"]],
  ["components/home/HeroCarousel.tsx", ["preorderBadge"]],
  ["components/product/SealedDetailView.tsx", ["preorderBar", "promisedDate", "shipsByPromise"]],
]) {
  test(`${file}: nenhum texto de pré-venda lê o relógio no desenho`, () => {
    const code = src(file);
    assert.doesNotMatch(code, /storeToday|new Date\(|Date\.now\(/);
    assert.match(code, /const today = useStoreDay\(\);/);
    const found = [...code.matchAll(DATED)].map((m) => m[0]);
    for (const name of calls) {
      assert.ok(found.some((c) => c.startsWith(`${name}(`)), `${name} sumiu de ${file}`);
    }
    for (const c of found) {
      assert.match(c, /, today\)$/, `${c} sem o dia do servidor`);
    }
  });
}
