import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 208, parte B (G306): sem resultado, "presente" e "natal" levam ao guia de presentes,
// e número solto no meio de outras palavras não vira sugestão.
const { isGiftSearch, searchCatalog } = await import("../lib/search.ts");
const { guideBySlug, guidePath } = await import("../lib/guides.ts");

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

const base = { game: "pokemon", set: "", price: 1000, qty: 1, language: "" };
const CATALOG = {
  sealed: [{ ...base, kind: "sealed", slug: "booster", name: "Booster coleção de 30 Anos Japonês" }],
  singles: [
    { ...base, kind: "single", slug: "charizard", name: "Charizard ex", set: "MEW", number: "199", condition: "NM" },
    { ...base, kind: "single", slug: "carta-100", name: "Pikachu", set: "ASC", number: "100", condition: "NM" },
  ],
  accessories: [],
  soldOut: { singles: [], sealed: [], accessories: [] },
};
const { default: NoResults } = await import("../components/search/NoResults.tsx");
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const tela = (term) => {
  const { parts, byNumber } = searchCatalog(CATALOG, term);
  return renderToStaticMarkup(createElement(NoResults, { term, parts, byNumber, catalog: CATALOG })).replace(/<!-- -->/g, "");
};
const texto = (html) => html.replace(/<[^>]+>/g, "");
const GUIA = guidePath(guideBySlug("presente-pokemon"));

test("presente e natal, com acento, maiúscula ou plural, são busca de presente", () => {
  for (const term of ["presente", "Presentes", "natal", "NATAL", "presente até 100 reais", "kit de natal", "carta para presentear"]) {
    assert.equal(isGiftSearch(term), true, term);
  }
  for (const term of ["", "100", "booster", "charizard", "199/165", "presença", "natalia"]) {
    assert.equal(isGiftSearch(term), false, term);
  }
});

test("sem resultado, a busca de presente leva ao guia e não sugere carta nem booster", () => {
  for (const term of ["presente", "natal", "presente até 100 reais"]) {
    const html = tela(term);
    assert.match(html, new RegExp(`<a [^>]*href="${GUIA}"[^>]*>VER O GUIA DE PRESENTES</a>`), term);
    assert.match(texto(html), /Confira a escrita\.Procurando um presente\? O guia mostra o que comprar por pessoa e por faixa de preço\./, term);
    assert.doesNotMatch(html, /href="\/buscar/, term);
  }
});

test("presente com o nome de um produto mantém a sugestão do nome", () => {
  const html = tela("presente pokemon charizard");
  assert.match(html, /href="\/buscar\?q=[^"]*charizard"/);
  assert.match(html, /VER O GUIA DE PRESENTES/);
});

test("número solto só sai da sugestão quando há outras palavras", () => {
  assert.deepEqual(searchCatalog(CATALOG, "até 100 reais").parts, []);
  assert.deepEqual(searchCatalog(CATALOG, "presente charizard 100").parts, ["charizard"]);
  // Sozinho, continua achando a carta 100.
  assert.deepEqual(searchCatalog(CATALOG, "100").singles.map((s) => s.slug), ["carta-100"]);
  // Com o nome, o número continua na parte sugerida.
  assert.deepEqual(searchCatalog(CATALOG, "pikachu 100 xyzw").parts, ["pikachu 100"]);
});

test("as outras buscas sem resultado não mudam", () => {
  const html = tela("xyzw");
  assert.doesNotMatch(html, /GUIA DE PRESENTES/);
  assert.match(texto(html), /Confira a escrita ou busque uma palavra só, como booster ou charizard\./);
});
