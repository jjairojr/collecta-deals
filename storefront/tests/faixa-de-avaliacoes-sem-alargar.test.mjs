import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 257 B, G793 (P2): com 3 ou mais avaliações, o "Nota x de 5" (sr-only, posição absoluta)
// dos cartões 3 em diante escapava do recorte da faixa de rolar e a página alargava para o
// lado no celular e no tablet (QA: 390 → 1240 px). O cartão precisa ser o bloco de posição
// (relative) de todo sr-only que tem dentro, na home e na /sobre.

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

const reviews = (n) => ({
  media: 4.8,
  total: n,
  recentes: Array.from({ length: n }, (_, i) => ({
    nota: 5,
    comentario: i === 0 ? "b".repeat(1000) : `Comentário ${i + 1}`,
    nomeExibido: `Cliente ${i + 1}.`,
    em: `2026-12-1${i + 1}T12:00:00Z`,
    resposta: { texto: "a".repeat(1000), em: `2026-12-1${i + 1}T13:00:00Z` },
  })),
});

const artigos = (html) => [...html.matchAll(/<article class="([^"]*)">([\s\S]*?)<\/article>/g)];

for (const [nome, Comp] of [
  ["home", HomeReviews],
  ["/sobre", AboutReviews],
]) {
  test(`${nome}: todo sr-only dos cartões fica preso no cartão (relative), com 3 e 5 avaliações`, () => {
    for (const n of [3, 5]) {
      const html = renderToStaticMarkup(createElement(Comp, { reviews: reviews(n) }));
      const a = artigos(html);
      assert.equal(a.length, n, `${nome}, ${n} avaliações`);
      for (const [, cls, dentro] of a) {
        assert.ok(dentro.includes('class="sr-only"'), "o cartão tem texto só para leitor de tela");
        assert.ok(cls.split(" ").includes("relative"), `${nome}, ${n} avaliações: cartão sem relative`);
      }
    }
  });
}
