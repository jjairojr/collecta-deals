import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 257 B, G791 (review/design.md, 19/12): na home, a resposta da loja mostra no máximo
// 4 linhas e, quando passa disso, o link "Ver resposta inteira" leva a /sobre#avaliacoes.
// Em /sobre a resposta aparece inteira, sem link. O comentário do cliente não muda.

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

const { respostaPassaDe4Linhas } = await import("../lib/avaliacoes.ts");
const { HomeReviews, AboutReviews } = await import("../components/avaliacoes/StoreReviewsBlock.tsx");
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");

const CURTA = "Valeu, Bruno! Já ajustamos a postagem.";
const LONGA = "a".repeat(1000);

const reviews = (...respostas) => ({
  media: 4.8,
  total: respostas.length,
  recentes: respostas.map((texto, i) => ({
    nota: 5,
    comentario: `Comentário ${i + 1}`,
    nomeExibido: `Cliente ${i + 1}.`,
    em: `2026-12-1${i + 1}T12:00:00Z`,
    resposta: { texto, em: `2026-12-1${i + 1}T13:00:00Z` },
  })),
});

const home = (...r) => renderToStaticMarkup(createElement(HomeReviews, { reviews: reviews(...r) }));
const sobre = (...r) => renderToStaticMarkup(createElement(AboutReviews, { reviews: reviews(...r) }));

const respostaP = (html) =>
  [...html.matchAll(/<p class="([^"]*text-\[#c9c9d1\][^"]*)">/g)].map((m) => m[1].split(" "));
const LINK = /<a class="([^"]*)" href="\/sobre#avaliacoes">Ver resposta inteira<span class="sr-only"> de ([^<]*)<\/span><\/a>/g;
const links = (html) => [...html.matchAll(LINK)];

test("respostaPassaDe4Linhas: casos do design", () => {
  assert.equal(respostaPassaDe4Linhas(CURTA), false);
  assert.equal(respostaPassaDe4Linhas("a".repeat(120)), false);
  assert.equal(respostaPassaDe4Linhas("a".repeat(121)), true);
  assert.equal(respostaPassaDe4Linhas(["Oi", "tudo", "bem", "com", "você"].join("\n")), true);
  assert.equal(respostaPassaDe4Linhas(LONGA), true);
});

test("respostaPassaDe4Linhas: 4 parágrafos curtos cabem, linha vazia conta", () => {
  assert.equal(respostaPassaDe4Linhas("a\nb\nc\nd"), false);
  assert.equal(respostaPassaDe4Linhas("a\n\nb\nc\nd"), true);
});

test("home, resposta de 1000 letras: 4 linhas no máximo e o link para a resposta inteira", () => {
  const html = home(LONGA);
  const [p] = respostaP(html);
  assert.ok(p.includes("line-clamp-4"));
  const [m] = links(html);
  assert.ok(m, "falta o link");
  assert.equal(m[2], "Cliente 1.");
  for (const c of ["mt-1", "inline-flex", "min-h-11", "items-center", "text-sm", "text-brand-soft", "underline", "underline-offset-4"]) {
    assert.ok(m[1].split(" ").includes(c), `falta ${c}`);
  }
});

test("home, resposta curta: 4 linhas no máximo e sem link", () => {
  const html = home(CURTA);
  const [p] = respostaP(html);
  assert.ok(p.includes("line-clamp-4"));
  assert.equal(links(html).length, 0);
});

test("home, longa e curta na mesma linha: só a longa ganha o link", () => {
  const html = home(LONGA, CURTA);
  assert.equal(respostaP(html).length, 2);
  assert.ok(respostaP(html).every((p) => p.includes("line-clamp-4")));
  assert.deepEqual(
    links(html).map((m) => m[2]),
    ["Cliente 1."],
  );
});

test("/sobre: resposta inteira, sem corte e sem link", () => {
  const html = sobre(LONGA, CURTA);
  assert.equal(respostaP(html).length, 2);
  assert.ok(respostaP(html).every((p) => !p.includes("line-clamp-4")));
  assert.equal(links(html).length, 0);
  assert.ok(html.includes(LONGA));
});

test("o comentário do cliente continua com 6 linhas, na home e em /sobre", () => {
  for (const html of [home(LONGA), sobre(LONGA)]) {
    assert.match(html, /<p class="mt-3 line-clamp-6 [^"]*">Comentário 1<\/p>/);
  }
});
