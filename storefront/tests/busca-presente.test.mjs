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
  sealed: [
    { ...base, kind: "sealed", slug: "booster", name: "Booster coleção de 30 Anos Japonês" },
    { ...base, kind: "sealed", slug: "etb", name: "Coleção Treinador Avançado - Reinado Delta" },
  ],
  singles: [
    { ...base, kind: "single", slug: "charizard", name: "Charizard ex", set: "MEW", number: "199", condition: "NM" },
    { ...base, kind: "single", slug: "carta-100", name: "Pikachu", set: "ASC", number: "100", condition: "NM" },
    // No ar, o número também vem dentro do nome da carta.
    { ...base, kind: "single", slug: "zacian", name: "Zacian (#100/094)", set: "ASC", number: "100/094", condition: "NM" },
    { ...base, kind: "single", slug: "carta-165", name: "Mew ex", set: "ASC", number: "165", condition: "NM" },
  ],
  accessories: [
    { ...base, kind: "accessory", game: "acessorios", slug: "meeple", name: "Shield Meeple BR - Transparente (100 Unidades)" },
  ],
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
    // Lote 284 (G859): o título é só o termo, sem "Não achamos" nem "Confira a escrita", e o
    // aviso para leitor de tela é a frase do guia.
    assert.match(html, new RegExp(`<h1[^>]*>“${term}”</h1>`), term);
    assert.doesNotMatch(html, /Não achamos|Confira a escrita/, term);
    assert.match(html, /<p role="status"[^>]*>Procurando um presente\? O guia mostra o que comprar por pessoa e por faixa de preço\.<\/p>/, term);
    assert.equal(html.match(/role="status"/g).length, 1, term);
    assert.doesNotMatch(html, /href="\/buscar/, term);
  }
});

test("presente com o nome de um produto mantém a sugestão do nome", () => {
  const html = tela("presente pokemon charizard");
  assert.match(html, /href="\/buscar\?q=[^"]*charizard"/);
  assert.match(html, /VER O GUIA DE PRESENTES/);
  assert.match(texto(html), /^RESULTADO DA BUSCA“presente pokemon charizard”Busque só uma parte, como pokemon charizard\.Procurando um presente\?/);
  assert.equal(html.match(/role="status"/g).length, 1);
});

const sugere = (term) => searchCatalog(CATALOG, term).parts;

test("número solto só sai da sugestão quando há outras palavras", () => {
  assert.deepEqual(sugere("presente charizard 100"), ["charizard"]);
  // Sozinho, continua achando a carta 100 e o protetor.
  assert.deepEqual(searchCatalog(CATALOG, "100").singles.map((s) => s.slug), ["zacian", "carta-100"]);
  // Com o nome, o número continua na parte sugerida.
  assert.deepEqual(sugere("pikachu 100 xyzw"), ["pikachu 100"]);
});

test("o número que é nome de produto ou de coleção em estoque continua sugerido", () => {
  // 151 é a coleção do Charizard (MEW).
  assert.deepEqual(sugere("etb 151"), ["etb", "151"]);
  assert.deepEqual(sugere("coleção 151"), ["coleção", "151"]);
  assert.deepEqual(sugere("expansão 151"), ["151"]);
  assert.deepEqual(sugere("expansão 30"), ["30"]);
  // Sem produto da coleção em estoque, o 151 não é sugerido.
  const semMew = { ...CATALOG, singles: CATALOG.singles.filter((s) => s.set !== "MEW") };
  assert.deepEqual(searchCatalog(semMew, "expansão 151").parts, []);
});

test("a busca só de números continua com as sugestões de antes", () => {
  assert.deepEqual(sugere("199 165"), ["199", "165"]);
});

test("número em frase de preço nunca é sugerido", () => {
  for (const term of [
    "até 100 reais",
    "presente até 100 reais",
    "presente até 150",
    "até 30 reais",
    "ATÉ 30",
    "por 30",
    "R$ 30 presente",
    "presente 30 reais",
    "presente 1 real",
    "expansão até 151",
  ]) {
    assert.deepEqual(sugere(term), [], term);
  }
  // Nem grudado no nome: "booster 30" seria o dos 30 Anos.
  assert.deepEqual(sugere("booster 30 reais"), ["booster"]);
  // O 151 fora do preço continua.
  assert.deepEqual(sugere("expansão 151 até 30 reais"), ["151"]);
});

test("as outras buscas sem resultado não mudam", () => {
  const html = tela("xyzw");
  assert.doesNotMatch(html, /GUIA DE PRESENTES/);
  assert.match(texto(html), /Confira a escrita ou busque uma palavra só, como booster, sleeve ou charizard\./);
  // Lote 284: a busca comum segue com "Não achamos" e o aviso de leitor de tela no "Confira a escrita".
  assert.match(html, /<h1[^>]*>Não achamos “xyzw”<\/h1>/);
  assert.match(html, /<p role="status"[^>]*>Confira a escrita ou busque/);
});
