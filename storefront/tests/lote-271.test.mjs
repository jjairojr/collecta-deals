import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { byRelevance, byLowestPrice } = await import("../lib/sealed-sort.ts");

const p = (slug, extra = {}) => ({ slug, price: 1000, qty: 5, ...extra });
const slugs = (list) => list.map((x) => x.slug);

test("lote 271: empate mantém a ordem do cadastro", () => {
  const list = [p("a"), p("b"), p("c"), p("d")];
  assert.deepEqual(slugs(byRelevance(list)), ["a", "b", "c", "d"]);
  const promos = [p("a", { promo: "Natal" }), p("b", { wasPrice: 2000 }), p("c", { promo: "Natal" })];
  assert.deepEqual(slugs(byRelevance(promos)), ["a", "b", "c"]);
});

test("lote 271: promoção antes de sem promoção", () => {
  const list = [p("a"), p("b"), p("promo", { promo: "Natal", wasPrice: 1500 }), p("c"), p("de-por", { wasPrice: 1200 })];
  assert.deepEqual(slugs(byRelevance(list)), ["promo", "de-por", "a", "b", "c"]);
});

test("lote 271: wasPrice igual ou abaixo do preço não conta como promoção", () => {
  const list = [p("a"), p("igual", { wasPrice: 1000 }), p("abaixo", { wasPrice: 900 })];
  assert.deepEqual(slugs(byRelevance(list)), ["a", "igual", "abaixo"]);
});

test("lote 271: destaque primeiro, depois promoção", () => {
  const list = [p("a"), p("promo", { promo: "Natal" }), p("dest", { featured: true }), p("b"), p("dest2", { featured: true, promo: "Natal" })];
  assert.deepEqual(slugs(byRelevance(list)), ["dest", "dest2", "promo", "a", "b"]);
});

test("lote 271: esgotado sempre por último, mesmo em destaque ou promoção", () => {
  const list = [
    p("fora", { soldOut: true, featured: true }),
    p("a"),
    p("zero", { qty: 0, promo: "Natal" }),
    p("promo", { promo: "Natal" }),
    p("dest", { featured: true }),
  ];
  assert.deepEqual(slugs(byRelevance(list)), ["dest", "promo", "a", "fora", "zero"]);
});

test("lote 271: não muda a lista de entrada nem os itens", () => {
  const list = [p("a"), p("promo", { promo: "Natal", wasPrice: 1500 })];
  const copy = structuredClone(list);
  const out = byRelevance(list);
  assert.deepEqual(list, copy);
  assert.deepEqual(out.find((x) => x.slug === "promo"), copy[1]);
  assert.equal(out.length, list.length);
});

test("lote 271: o caso real do catálogo de 21/12 (booster 30 JP sobe para 3º em Pokémon)", () => {
  // Recorte da ordem do cadastro em /selado/pokemon no ar, 21/12: 2 destaques e 1 promoção.
  const list = [
    p("box-torneios-mega-rayquaza"),
    p("baralho-liga-mega-greninja"),
    p("mini-lata-30-anos"),
    p("kit-display-sylveon", { featured: true }),
    p("kit-display-greninja", { featured: true }),
    p("booster-box-30-anos-jp"),
    p("booster-30-anos-jp", { promo: "Promoção de Natal", wasPrice: 6990 }),
    p("etb-pitch-black"),
  ];
  const out = slugs(byRelevance(list));
  assert.deepEqual(out.slice(0, 3), ["kit-display-sylveon", "kit-display-greninja", "booster-30-anos-jp"]);
  assert.deepEqual(out.slice(3), ["box-torneios-mega-rayquaza", "baralho-liga-mega-greninja", "mini-lata-30-anos", "booster-box-30-anos-jp", "etb-pitch-black"]);
});

const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

test("lote 271: \"Menor preço\" parte da lista da página, igual à main", () => {
  const src = strip(readFileSync(new URL("../components/sealed/SortableSealedGrid.tsx", import.meta.url), "utf8"));
  assert.match(src, /lowest \? byLowestPrice\(list\) : byRelevance\(list\)/);
  // Empate de preço: a ordem do cadastro, não a da relevância.
  const list = [p("a", { price: 500 }), p("promo", { price: 500, promo: "Natal" }), p("b", { price: 100 })];
  assert.deepEqual(slugs(byLowestPrice(list)), ["b", "a", "promo"]);
});

test("lote 271: o início usa a mesma ordem nas prateleiras de selados", () => {
  const src = strip(readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8"));
  assert.match(src, /const byFeatured = byRelevance\(sealed\);/);
  assert.match(src, /byFeatured\.filter\(\(s\) => s\.game === "pokemon"\)\.slice\(0, 8\)/);
  assert.match(src, /byFeatured\.filter\(\(s\) => s\.game !== "pokemon"\)\.slice\(0, 4\)/);
});
