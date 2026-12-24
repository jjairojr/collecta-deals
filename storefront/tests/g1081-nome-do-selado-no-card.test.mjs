import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1081: nome de selado com uma palavra muito longa (sem espaço) era cortado no card,
// em vez de quebrar a linha. O nome do cadastro não muda. Catálogo inventado.

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") {
      return { url: "data:text/javascript,export default function Link(p){return globalThis.__g1081Link(p)}", shortCircuit: true };
    }
    if (spec === "next/image") {
      return { url: "data:text/javascript,export default function Image(p){return globalThis.__g1081Img(p)}", shortCircuit: true };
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
globalThis.__g1081Img = ({ alt, src }) => createElement("img", { alt, src: String(src) });
globalThis.__g1081Link = ({ href, className, children }) => createElement("a", { href, className }, children);
const { default: SealedCard } = await import("../components/SealedCard.tsx");

const NOME = "Deck Inicial Teste ST-99 CapitaoInventadoComNomeMuitoLongoSemEspaco";
const selado = {
  kind: "sealed",
  slug: "deck-inicial-teste-st-99",
  name: NOME,
  meta: "Coleção Teste",
  price: 7990,
  qty: 4,
};
const html = () => renderToStaticMarkup(createElement(SealedCard, { item: selado })).replace(/<!-- -->/g, "");

test("G1081: o nome do selado quebra em qualquer ponto em vez de ser cortado", () => {
  const h3 = html().match(/<h3 class="([^"]+)">([^<]*)<\/h3>/);
  assert.ok(h3, "o card tem o h3 do nome");
  const classes = h3[1].split(" ");
  assert.ok(classes.includes("[overflow-wrap:anywhere]"));
  // O resto fica como estava: mesmo limite de linhas, tamanho e cor.
  for (const c of ["font-display", "line-clamp-8", "text-base", "font-bold", "leading-tight", "text-outline", "sm:line-clamp-4", "sm:text-xl"]) {
    assert.ok(classes.includes(c), c);
  }
  // O nome vai inteiro, do jeito do cadastro.
  assert.equal(h3[2], NOME);
});

test("G1081: só o h3 do SealedCard muda", () => {
  const src = readFileSync(new URL("../components/SealedCard.tsx", import.meta.url), "utf8");
  assert.equal(src.match(/\[overflow-wrap:anywhere\]/g).length, 1);
});
