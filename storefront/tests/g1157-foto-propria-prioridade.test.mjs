import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1157: a foto própria (/api/item-photos/, que passa pelo next/image) com priority já carrega
// na hora e ganha o pedido no <head>, mas o Next 15 não põe prioridade alta na <img>. A foto
// de fora já tinha fetchPriority="high" (G601). Agora a própria também, só com priority.
// Aqui o next/image é o de verdade, para provar o atributo na <img> que sai. Foto inventada.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/image") {
      // O pacote do Next não tem mapa de exports, e o next/image.js é CommonJS.
      const real = JSON.stringify(import.meta.resolve("next/image.js"));
      const fonte = `import m from ${real}; export default m.default;`;
      return { url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true };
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

const { createElement: h } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { default: ArtPlaceholder } = await import("../components/ui/ArtPlaceholder.tsx");

const PROPRIA = "/api/item-photos/inventada-1157.jpg";
const DE_FORA = "https://fotos.invalid/inventada-1157.jpg";

const img = (html) => {
  const tags = [...html.matchAll(/<img [^>]*>/g)].map(([t]) => t);
  assert.equal(tags.length, 1, html);
  const tag = tags[0];
  return {
    src: tag.match(/src="([^"]*)"/)?.[1] ?? "",
    loading: tag.match(/loading="([^"]*)"/)?.[1],
    prioridade: tag.match(/fetchPriority="([^"]*)"/i)?.[1],
  };
};
const foto = (props) => renderToStaticMarkup(h(ArtPlaceholder, { label: "Caixa", alt: "Caixa inventada", ...props }));

test("G1157.1: foto própria com priority sai com prioridade alta e na hora", () => {
  const f = img(foto({ imageURL: PROPRIA, priority: true }));
  assert.match(f.src, /^\/_next\/image\?url=%2Fapi%2Fitem-photos%2Finventada-1157\.jpg/, "passa pelo next/image");
  assert.equal(f.prioridade, "high");
  assert.notEqual(f.loading, "lazy");
});

test("G1157.2: foto própria sem priority fica na rolagem, sem prioridade alta", () => {
  const f = img(foto({ imageURL: PROPRIA }));
  assert.equal(f.loading, "lazy");
  assert.equal(f.prioridade, undefined);
});

test("G1157.3: foto de fora segue como na G601", () => {
  assert.deepEqual(
    [img(foto({ imageURL: DE_FORA, priority: true })), img(foto({ imageURL: DE_FORA }))].map((f) => [f.loading, f.prioridade]),
    [["eager", "high"], ["lazy", "auto"]],
  );
});
