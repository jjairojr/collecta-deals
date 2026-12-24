import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 257 B, grade da home (review/design.md, 18/12): no computador, uma linha só e sempre cheia.
// 0 ou 1 cartão em 2 colunas; 2 a 5 em 3 colunas, com a nota e os 2 mais recentes, e o resto
// escondido no computador. Com 3 ou mais, um link para /sobre#avaliacoes. Celular e /sobre não mudam.

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") {
      return next("next/link.js", ctx);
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

const { HomeReviews, AboutReviews } = await import("../components/avaliacoes/StoreReviewsBlock.tsx");
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");

const card = (i) => ({ nota: 5, comentario: `Comentário ${i}`, nomeExibido: `Cliente ${i}.`, em: `2026-12-1${i}T12:00:00Z` });
const reviews = (n) => ({ media: 4.8, total: n, recentes: Array.from({ length: n }, (_, i) => card(i + 1)) });
const home = (n) => renderToStaticMarkup(createElement(HomeReviews, { reviews: reviews(n) }));

const gridClass = (html) => html.match(/<div class="(lg:grid [^"]*)">/)?.[1];
const items = (html) => [...html.matchAll(/<li class="([^"]*)"/g)].map((m) => m[1]);
const LINK = /<a class="([^"]*)" href="\/sobre#avaliacoes">Ver mais avaliações<\/a>/;

test("sem avaliação, nada aparece", () => {
  assert.equal(renderToStaticMarkup(createElement(HomeReviews, { reviews: null })), "");
});

test("0 e 1 cartão: 2 colunas no computador, sem link", () => {
  for (const n of [0, 1]) {
    const html = home(n);
    assert.equal(gridClass(html), "lg:grid lg:grid-cols-2 lg:gap-5", `${n} cartão`);
    assert.equal(items(html).length, n);
    assert.ok(!items(html).some((c) => c.includes("lg:hidden")));
    assert.doesNotMatch(html, LINK);
  }
});

test("2 a 5 cartões: 3 colunas, só os 2 mais recentes no computador", () => {
  for (const [n, hidden] of [
    [2, 0],
    [3, 1],
    [4, 2],
    [5, 3],
  ]) {
    const html = home(n);
    assert.equal(gridClass(html), "lg:grid lg:grid-cols-3 lg:gap-5", `${n} cartões`);
    const li = items(html);
    assert.equal(li.length, n, "o celular continua com todos os cartões na faixa");
    assert.equal(li.filter((c) => c.split(" ").includes("lg:hidden")).length, hidden, `${n} cartões`);
    // Os escondidos são do 3º em diante; os 2 primeiros (mais recentes) ficam.
    li.forEach((c, i) => assert.equal(c.split(" ").includes("lg:hidden"), i >= 2, `cartão ${i + 1} de ${n}`));
  }
});

test("link Ver mais avaliações: só com 3 ou mais cartões, só no computador, 44 px de toque", () => {
  for (const n of [2]) {
    assert.doesNotMatch(home(n), LINK, `${n} cartões`);
  }
  for (const n of [3, 5]) {
    const m = home(n).match(LINK);
    assert.ok(m, `${n} cartões`);
    const cls = m[1].split(" ");
    for (const c of ["hidden", "lg:inline-flex", "min-h-11", "items-center", "mt-4", "text-sm", "text-brand-soft", "underline", "underline-offset-4"]) {
      assert.ok(cls.includes(c), `falta ${c}`);
    }
  }
});

test("celular não muda: faixa de rolar com a mesma largura de cartão", () => {
  for (const c of items(home(5))) {
    for (const k of ["flex", "w-[82%]", "shrink-0", "snap-start", "lg:w-auto"]) {
      assert.ok(c.split(" ").includes(k), `falta ${k}`);
    }
  }
  assert.match(home(5), /<ul role="list" class="[^"]*overflow-x-auto[^"]*lg:contents/);
});

test("/sobre não muda: todos os cartões, sem esconder nada e sem o link", () => {
  const html = renderToStaticMarkup(createElement(AboutReviews, { reviews: reviews(5) }));
  assert.equal((html.match(/<article /g) || []).length, 5);
  assert.ok(!html.includes("lg:hidden"));
  assert.doesNotMatch(html, LINK);
  assert.match(html, /id="avaliacoes"/);
});
