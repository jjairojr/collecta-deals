import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

// G1014 e G1015: a tela avisa pelo SKU antes de juntar, e mostra o aviso de refazer
// o frete quando o servidor juntou sem redividir. Só dado fictício.
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { MERGE_CARDS_WARNING, MERGE_PRODUCTS_REFUSED, mergeCheck, mergeWarning } = await vite.ssrLoadModule("/src/mergeCheck.ts");
const { errorMessage } = await vite.ssrLoadModule("/src/errors.ts");
const { MergeBar } = await vite.ssrLoadModule("/src/components/PurchasesPage.tsx");
const { default: MergeWarning } = await vite.ssrLoadModule("/src/components/MergeWarning.tsx");

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const goSource = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

const lot = (over) => ({
  id: over.id ?? "x",
  kind: "sealed",
  game: "pokemon",
  gameName: "Pokémon",
  name: "Booster Box Exemplo A",
  number: "",
  set: "SEALED",
  buyBRL: 300,
  qty: 1,
  shippingBRL: 0,
  costBRL: 300,
  realized: false,
  createdAt: "2026-12-01T10:00:00Z",
  ...over,
});
const card = (over) => lot({ kind: undefined, name: "Carta Exemplo", number: "EX01-001", set: "EX01", ...over });

const cases = [
  ["selados diferentes", [lot({}), lot({ name: "Booster Box Exemplo B" })], "differentProducts"],
  ["selado igual com maiúscula e espaço", [lot({}), lot({ name: "  booster   box EXEMPLO a " })], "ok"],
  ["selado de estado diferente", [lot({ condition: "Lacrado" }), lot({ condition: "Caixa amassada" })], "differentProducts"],
  ["acessórios diferentes", [lot({ kind: "accessory", name: "Sleeve Preto" }), lot({ kind: "accessory", name: "Sleeve Azul" })], "differentProducts"],
  ["acessório igual", [lot({ kind: "accessory", name: "Sleeve Preto" }), lot({ kind: "accessory", name: "Sleeve Preto" })], "ok"],
  ["carta com selado", [card({ name: "Exemplo" }), lot({ name: "Exemplo" })], "differentProducts"],
  ["selado no meio de três", [lot({}), lot({}), lot({ name: "Starter Deck Exemplo" })], "differentProducts"],
  ["cartas de número diferente", [card({}), card({ number: "EX02-002" })], "differentCards"],
  ["cartas de versão e estado diferentes", [card({ variant: "Parallel", condition: "NM" }), card({ condition: "LP" })], "differentCards"],
  ["cartas iguais", [card({}), card({ name: "carta  exemplo" })], "ok"],
  ["jogo não conta: o servidor junta dentro de um jogo", [lot({ game: "pokemon" }), lot({ game: "" })], "ok"],
  ["um só", [lot({})], "ok"],
];

for (const [name, parts, want] of cases) {
  test(`mergeCheck: ${name}`, () => {
    assert.equal(mergeCheck(parts), want);
  });
}

test("a frase da recusa é a mesma do servidor, e o painel mostra como veio", () => {
  const store = goSource("internal/trades/store.go");
  assert.ok(store.includes(`errors.New("${MERGE_PRODUCTS_REFUSED}")`), "a frase de store.go mudou sem a tela");
  assert.equal(errorMessage(400, MERGE_PRODUCTS_REFUSED, true), MERGE_PRODUCTS_REFUSED);
});

test("o aviso de refazer o frete é o do servidor", () => {
  const api = goSource("internal/api/trades.go");
  const m = /const mergeShippingWarning = "([^"]+)"/.exec(api);
  assert.ok(m, "mergeShippingWarning sumiu de trades.go");
  assert.equal(mergeWarning({ id: "a", warning: m[1] }), m[1]);
  assert.equal(mergeWarning({ id: "a" }), "");
  assert.equal(mergeWarning(undefined), "");
  assert.match(m[1], /Compras/);
  assert.match(m[1], /frete/);
});

test("Compras: selados diferentes travam o botão e dizem por quê", () => {
  const html = renderToStaticMarkup(h(MergeBar, { items: [lot({ id: "a" }), lot({ id: "b", name: "Booster Box Exemplo B" })], onDone: () => {} }));
  assert.match(html, /só dá para juntar lotes do mesmo produto/);
  assert.match(html, /<button[^>]*\sdisabled=""[^>]*>.*Juntar em um lote/s);
});

test("Compras: cartas diferentes seguem juntando", () => {
  const html = renderToStaticMarkup(h(MergeBar, { items: [card({ id: "a" }), card({ id: "b", number: "EX02-002" })], onDone: () => {} }));
  assert.doesNotMatch(html, /mesmo produto/);
  assert.doesNotMatch(html, /<button[^>]*\sdisabled=""[^>]*>.*Juntar em um lote/s);
});

test("Compras: o mesmo selado junta", () => {
  const html = renderToStaticMarkup(h(MergeBar, { items: [lot({ id: "a" }), lot({ id: "b" })], onDone: () => {} }));
  assert.doesNotMatch(html, /<button[^>]*\sdisabled=""[^>]*>.*Juntar em um lote/s);
});

test("o aviso do frete aparece como status e fecha", () => {
  const html = renderToStaticMarkup(h(MergeWarning, { onClose: () => {} }, "Juntado. Refaça o frete."));
  assert.match(html, /role="status"/);
  assert.match(html, /Juntado\. Refaça o frete\./);
  assert.match(html, /Fechar/);
  assert.equal(renderToStaticMarkup(h(MergeWarning, { onClose: () => {} }, "")), "");
});

test("as duas telas guardam e mostram o aviso do servidor depois de juntar", () => {
  const purchases = read("src/components/PurchasesPage.tsx");
  const bar = purchases.slice(purchases.indexOf("export function MergeBar"), purchases.indexOf("function CostInput"));
  assert.match(bar, /setWarn\(mergeWarning\(merged\)\)/);
  assert.match(bar, /<MergeWarning onClose=\{\(\) => setWarn\(""\)\}>\{warn\}<\/MergeWarning>/);
  assert.match(bar, /if \(items\.length === 0\) \{\s*return warn \?/);
  assert.match(bar, /\{warn && <div className="w-full">\{closeWarn\}<\/div>\}/);

  const stock = read("src/components/StockPage.tsx");
  assert.match(stock, /warn = mergeWarning\(await mergeTrades\(/);
  assert.match(stock, /setMergeWarn\(warn\)/);
  assert.match(stock, /<MergeWarning[^>]*onClose=\{\(\) => setMergeWarn\(""\)\}>\s*\{mergeWarn\}\s*<\/MergeWarning>/);
});

test("Estoque: a confirmação usa o SKU, trava o Combinar e troca o aviso de carta", () => {
  const stock = read("src/components/StockPage.tsx");
  assert.match(stock, /const check = mergeCheck\(selectedTrades\)/);
  assert.match(stock, /mergePreview\.check === "differentCards" && \(\s*<div[^>]*amber[^>]*>\s*\{MERGE_CARDS_WARNING\}/);
  assert.match(stock, /mergePreview\.check === "differentProducts" && \(\s*<div role="alert"[^>]*rose[^>]*>\s*\{MERGE_PRODUCTS_REFUSED\}/);
  assert.match(stock, /disabled=\{merging \|\| mergePreview\.check === "differentProducts"\}/);
  assert.match(stock, /if \(!mergePreview \|\| mergePreview\.check === "differentProducts"\) \{\s*return;/);
  assert.doesNotMatch(stock, /cartas com números diferentes/);
  assert.match(MERGE_CARDS_WARNING, /número, versão ou estado/);
});
