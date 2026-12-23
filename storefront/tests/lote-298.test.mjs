import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// A tela em .tsx, como em busca-presente.test.mjs.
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

// Lote 298 (G999): a busca só pelo número com o total confere o total, também no nome, e
// não traz carta de outro jogo. Texto do Designer (design.md, "Telas de busca", regra 2).
const { searchCatalog } = await import("../lib/search.ts");
const { default: NoResults } = await import("../components/search/NoResults.tsx");
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { CartProvider } = await import("../lib/cart.tsx");

const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
// Cartas de teste com o número 25, com preço de teste. A Iron Leaves e a Riftbound são as do
// print do Explorer (E412); a Pikachu da SV2A traz o total no nome.
const IRON = { slug: "t-iron-leaves", game: "pokemon", name: "Iron Leaves ex (#025/162)", set: "TEF", number: "025" };
const RIFT = { slug: "t-hierophant", game: "riftbound", name: "Esteemed Hierophant", set: "VEN", number: "25" };
const PIKA = { slug: "t-pikachu", game: "pokemon", name: "Pikachu (#025/165)", set: "SV2A", number: "025" };
const PROMO = { slug: "t-promo", game: "pokemon", name: "Exemplo Promo", set: "SVP", number: "025" };
const catalog = (extra) => ({
  singles: [...raw.singles, ...extra].map((s) => ({ kind: "single", language: "", condition: "NM", price: 100, qty: 1, ...s })),
  sealed: raw.sealed.map((s) => ({ kind: "sealed", set: "", ...s })),
  accessories: raw.accessories.map((s) => ({ kind: "accessory", game: "acessorios", set: "", ...s })),
  soldOut: { singles: [], sealed: [], accessories: [] },
});
const FULL = catalog([IRON, RIFT, PROMO, PIKA]);
// Como no ar em 23/12: só a Iron Leaves e a Riftbound têm o número 25.
const LIVE = catalog([IRON, RIFT]);
const slugs = (list) => list.map((s) => s.slug);
const tela = (cat, term) => {
  const { parts, byNumber } = searchCatalog(cat, term);
  const screen = createElement(NoResults, { term, parts, byNumber, catalog: cat });
  return renderToStaticMarkup(createElement(CartProvider, null, screen))
    .replace(/<!-- -->/g, "")
    .replace(/&quot;/g, '"');
};
const texto = (html) => html.replace(/<[^>]+>/g, "");

test("025/165: a Pikachu da SV2A, sem a Iron Leaves 025/162 e sem a carta de Riftbound", () => {
  // Com o total no nome, a Pikachu sai na busca normal.
  const r = searchCatalog(FULL, "025/165");
  assert.deepEqual(slugs(r.singles), ["t-pikachu"]);
  assert.equal(r.byNumber, undefined);
  // Sem ela, só fica a carta Pokémon sem total, e o exemplo da tela a acha.
  const cat = catalog([IRON, RIFT, PROMO]);
  const b = searchCatalog(cat, "025/165");
  assert.deepEqual(slugs(b.byNumber.singles), ["t-promo"]);
  const html = tela(cat, "025/165");
  assert.match(html, /href="\/buscar\?q=exemplo\+promo\+025%2F165"/);
  assert.equal(searchCatalog(cat, "exemplo promo 025/165").singles[0].slug, "t-promo");
  assert.doesNotMatch(texto(html), /iron leaves|hierophant/i);
});

test("025/162 acha a Iron Leaves, e a Pikachu de 165 não entra", () => {
  const r = searchCatalog(FULL, "025/162");
  assert.deepEqual(slugs(r.singles), ["t-iron-leaves"]);
  assert.equal(r.byNumber, undefined);
});

test("total no nome com outro número não confirma nada", () => {
  const other = catalog([{ slug: "t-other", game: "pokemon", name: "Exemplo (#024/165)", set: "SV2A", number: "025" }]);
  assert.deepEqual(slugs(searchCatalog(other, "025/165").byNumber.singles), ["t-other"]);
  assert.deepEqual(slugs(searchCatalog(other, "025/166").byNumber.singles), ["t-other"]);
});

test("como no ar: 025/165 mostra \"Não achamos\", o texto novo e nenhum link de exemplo", () => {
  const r = searchCatalog(LIVE, "025/165");
  assert.deepEqual(r.byNumber.singles, []);
  const html = tela(LIVE, "025/165");
  const t = texto(html);
  assert.ok(t.includes("Não achamos “025/165”"), t);
  assert.ok(
    t.includes("Nenhuma carta em estoque com o número 025/165. Busque com o nome da carta junto, ou pergunte no WhatsApp."),
    t,
  );
  assert.doesNotMatch(t, /charizard 025|iron leaves/i);
  assert.doesNotMatch(html, /href="\/buscar\?q=[^"]*025/);
});

test("número sem total e número com nome ficam como antes", () => {
  for (const cat of [FULL, LIVE]) {
    assert.equal(searchCatalog(cat, "025").byNumber, undefined);
    assert.equal(searchCatalog(cat, "iron leaves 025").singles[0].slug, "t-iron-leaves");
  }
  // O número sozinho ainda traz toda carta com ele, de qualquer jogo.
  const test25 = slugs(searchCatalog(FULL, "025").singles).filter((s) => s.startsWith("t-"));
  assert.deepEqual(test25.sort(), ["t-hierophant", "t-iron-leaves", "t-pikachu", "t-promo"]);
  // G390 segue: carta sem total de outra coleção Pokémon aparece (199/165).
  assert.deepEqual(
    searchCatalog(FULL, "199/165").byNumber.singles.map((s) => s.name).sort(),
    ["Charizard ex", "Psyduck"],
  );
});
