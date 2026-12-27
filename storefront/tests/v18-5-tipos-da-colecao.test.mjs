import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// A página é .tsx: transpila na hora, como nos outros testes de componente.
registerHooks({
  resolve(spec, ctx, next) {
    return next(/^next\/[\w-]+$/.test(spec) ? `${spec}.js` : spec, ctx);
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

// V18-5 (Designer, design.md "V18-5"): a description da coleção de selado listava os tipos pelo
// guia de formatos, que não tem pacote avulso nem o kit de pré-lançamento. GEM Pack dizia só
// "Booster Box" com 4 avulsos entre 8, e Vendetta também. Nomes como o catálogo entrega em
// 26/12/2026; os produtos entram no catálogo de teste só aqui.
const catalogo = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
const selado = (game, name, i) => ({
  sku: `sealed|${game}|v18-5-${i}|||`,
  slug: `v18-5-${i}`,
  game,
  gameLabel: game === "pokemon" ? "Pokémon" : "Riftbound",
  kind: "sealed",
  number: "",
  name,
  set: "SEALED",
  qty: 1,
  askBRL: 100,
  askUSD: 20,
  cardBRL: 110,
  addedAt: "2026-12-20T00:00:00Z",
});
catalogo.items.push(
  ...[
    ["pokemon", "(CHN) Caixa de Booster - Gem Pack Vol.2"],
    ["pokemon", "(CHN) Booster - Gem Pack Vol.2"],
    ["pokemon", "(CHN) Booster - Gem Pack Vol.7"],
    ["riftbound", "Booster Box Riftbound Vendetta"],
    ["riftbound", "Booster Riftbound Vendetta"],
    ["pokemon", "(PT-BR) Caixa de Booster - Megaevolução 6 - Reinado Delta"],
    ["pokemon", "(PT-BR) Booster Avulso - Megaevolução 6 - Reinado Delta"],
    ["pokemon", "(PT-BR) Desafio Estratégico - Megaevolução 6 - Reinado Delta (Kit Pré-Lançamento)"],
  ].map(([game, name], i) => selado(game, name, i)),
);
process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";
globalThis.fetch = async (url) =>
  new URL(String(url)).pathname === "/api/storefront"
    ? new Response(JSON.stringify(catalogo), { headers: { "content-type": "application/json" } })
    : new Response("", { status: 404 });

const { generateMetadata } = await import("../app/selado/[slug]/[colecao]/page.tsx");
const description = async (slug, colecao) =>
  (await generateMetadata({ params: Promise.resolve({ slug, colecao }) })).description;
const tipos = (d) => /na Collecta: (.*)\. Lacre original/.exec(d)?.[1];

test("V18-5: GEM Pack diz booster box e booster", async () => {
  assert.equal(tipos(await description("pokemon", "gem-pack")), "booster box e booster");
});

test("V18-5: Vendetta diz booster box e booster", async () => {
  assert.equal(tipos(await description("riftbound", "vendetta")), "booster box e booster");
});

test("V18-5: Reinado Delta traz o booster avulso e o kit de pré-lançamento", async () => {
  const d = tipos(await description("pokemon", "reinado-delta"));
  assert.match(d, /\bbooster box\b/);
  // G1223 V18-4: acima de 155, o formato vira a forma curta ("kit de pré-lançamento" → "kit").
  assert.match(d, /\bkit( de pré-lançamento)?\b/);
  assert.match(d, /(^|, | e )booster$/);
});

test("V18-5: os tipos vêm em minúscula, como no meio da frase, e sem travessão", async () => {
  for (const [slug, colecao] of [
    ["pokemon", "gem-pack"],
    ["riftbound", "vendetta"],
    ["pokemon", "reinado-delta"],
  ]) {
    const d = await description(slug, colecao);
    assert.ok(d.length <= 155, `${colecao}: ${d.length}`);
    assert.doesNotMatch(d, /Booster Box|Blister|Combo de/, d);
    assert.doesNotMatch(d, /—/, d);
    assert.match(d, /(produtos? )?selados? de .+ na Collecta: .+\. Lacre original, Pix ou cartão e envio para todo o Brasil\.$/, d);
  }
});
