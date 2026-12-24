import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// #435 Q8 (QA 22/12): o aviso da G939 é lido na tela, com o texto exato e as aspas curvas.
// A tela dos resultados é montada de verdade, com a busca do catálogo de teste.
const { searchCatalog } = await import("../lib/search.ts");

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/navigation") {
      return {
        url:
          "data:text/javascript,export const useRouter=()=>({push(){},refresh(){},replace(){}});" +
          "export const usePathname=()=>'/buscar';export const useSearchParams=()=>new URLSearchParams();",
        shortCircuit: true,
      };
    }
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

const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
const CATALOG = {
  singles: raw.singles.map((s) => ({ kind: "single", set: "", language: "", ...s })),
  sealed: raw.sealed.map((s) => ({ kind: "sealed", set: "", ...s })),
  accessories: raw.accessories.map((s) => ({ kind: "accessory", game: "acessorios", set: "", ...s })),
  soldOut: { singles: [], sealed: [], accessories: [] },
};
const { default: Results } = await import("../components/search/Results.tsx");
const { CartProvider } = await import("../lib/cart.tsx");
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const tela = (term) => {
  const result = searchCatalog(CATALOG, term);
  const html = renderToStaticMarkup(
    createElement(CartProvider, null, createElement(Results, { term, result, tipo: "", ordem: "" })),
  );
  return html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "\n").replace(/&quot;/g, '"');
};
const avisos = (texto) => texto.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("Não achamos"));

test("#435 Q8: o aviso da G939 sai com o texto exato, com as aspas curvas", () => {
  assert.deepEqual(avisos(tela("charizard 201")), ["Não achamos o número 201. Mostrando “charizard” em estoque."]);
  assert.deepEqual(avisos(tela("luffy 999")), ["Não achamos o número 999. Mostrando “luffy” em estoque."]);
});

test("#435 Q8: o número com barra sai inteiro no aviso", () => {
  assert.deepEqual(avisos(tela("ivysaur 134/132")), ["Não achamos o número 134/132. Mostrando “ivysaur” em estoque."]);
});

test("#435 Q8: número que existe e busca sem número não mostram o aviso", () => {
  for (const term of ["charizard", "mew 151", "199/165", "charizard ate 50"]) {
    const t = tela(term);
    // A tela foi montada: tem a linha do total.
    assert.match(t, /\d+ produtos? (em estoque|à venda)/, term);
    assert.deepEqual(avisos(t), [], term);
  }
});
