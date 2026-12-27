import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1224+G1225 (review/design.md, "G1224+G1225"): na busca sem resultado, as sugestões viram chips
// de 44 px fora da frase, e o "Em estoque agora" (ou a prateleira de presente) vem antes do
// WhatsApp e do Ver por tipo. Na busca de presente, a frase do guia fica só para o leitor de tela
// e o título da prateleira tem 24 px no celular. Catálogo inventado; a página de busca de verdade.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "@/lib/catalog") {
      return {
        url: "data:text/javascript,export const loadCatalog=async()=>globalThis.__g1224Catalog;",
        shortCircuit: true,
      };
    }
    if (spec === "next/navigation") {
      return {
        url:
          "data:text/javascript,export const useRouter=()=>({push(){},refresh(){},replace(){}});" +
          "export const usePathname=()=>'/buscar';export const useSearchParams=()=>new URLSearchParams();" +
          "export const notFound=()=>{throw new Error('notFound')};export const redirect=()=>{throw new Error('redirect')};",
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

const { searchCatalog } = await import("../lib/search.ts");
const { default: SearchPage } = await import("../app/buscar/page.tsx");
const { renderToStaticMarkup } = await import("react-dom/server");

const le = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const sealed = (slug, name, reais) => ({
  kind: "sealed", game: "pokemon", gameLabel: "Pokémon", set: "", language: "Português", qty: 2,
  slug, name, price: Math.round(reais * 100),
});
const LIST = [
  sealed("box-darkrai", "(PT-BR) Box Mega Forças Mega Darkrai", 119.9),
  sealed("baralho-umbreon", "(PT-BR) Baralho Batalha Umbreon", 110),
  sealed("mini-lata", "(PT-BR) Mini Lata - Celebração de 30 Anos", 90),
  sealed("baralho-espeon", "(PT-BR) Baralho Batalha Espeon", 110),
  sealed("blister-45", "(PT-BR) Blister Quádruplo Megaevolução", 45),
];
const catalogOf = (list) => ({
  sealed: list,
  singles: [],
  accessories: [],
  soldOut: { singles: [], sealed: [], accessories: [] },
  redirects: new Map(),
  games: [],
  navGames: [],
  live: false,
});
// "booster" e "sleeve" acham produto: viram os chips da busca comum.
const COM_EXEMPLOS = catalogOf([...LIST, sealed("booster-teste", "(PT-BR) Booster Teste", 30), sealed("sleeve-teste", "Sleeve Teste", 40)]);
const SEM_EXEMPLOS = catalogOf(LIST);

async function tela(term, catalog = COM_EXEMPLOS) {
  globalThis.__g1224Catalog = catalog;
  const tree = await SearchPage({ searchParams: Promise.resolve({ q: term }) });
  return renderToStaticMarkup(tree).replace(/<!-- -->/g, "");
}
const status = (html) => [...html.matchAll(/<p role="status"[^>]*>([\s\S]*?)<\/p>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").trim());
const chips = (html) => {
  const nav = /<nav aria-label="Sugestões de busca" class="([^"]*)">([\s\S]*?)<\/nav>/.exec(html);
  return nav ? { box: nav[1], links: [...nav[2].matchAll(/<a class="([^"]*)" href="([^"]*)">([^<]*)<\/a>/g)] } : undefined;
};
const emOrdem = (html, partes, msg) => {
  const pos = partes.map((p) => html.indexOf(p));
  assert.ok(pos.every((i) => i >= 0), `${msg}: ${partes.filter((_, i) => pos[i] < 0)}`);
  assert.deepEqual([...pos].sort((a, b) => a - b), pos, `${msg}: ordem`);
};

test("G1224: as sugestões viram chips de 44 px numa linha fora da frase, que termina em \":\"", async () => {
  const html = await tela("xyzw");
  assert.equal(searchCatalog(COM_EXEMPLOS, "xyzw").total, 0);
  assert.deepEqual(status(html), ["Confira a escrita ou busque uma palavra só:"]);
  const c = chips(html);
  assert.equal(c.box, "mt-3 flex flex-wrap gap-2");
  assert.deepEqual(c.links.map((l) => l[3]), ["booster", "sleeve"]);
  for (const [, classe, href, palavra] of c.links) {
    assert.equal(href, `/buscar?q=${palavra}`);
    for (const k of ["min-h-11", "rounded-full", "border-brand-soft/70", "max-w-full", "break-words", "focus-visible:outline-2"]) {
      assert.ok(classe.split(" ").includes(k), `${palavra}: ${k}`);
    }
    assert.doesNotMatch(classe, /underline/);
  }
  // Fora do <p role="status">: o leitor de tela lê a frase e depois a navegação.
  assert.doesNotMatch(/<p role="status"[^>]*>[\s\S]*?<\/p>/.exec(html)[0], /<a /);
});

test("G1224: com parte do termo, \"busque só uma parte:\" e a parte vira chip", async () => {
  const html = await tela("booster xyzw");
  assert.deepEqual(status(html), ["Confira a escrita ou busque só uma parte:"]);
  assert.deepEqual(chips(html).links.map((l) => l[3]), ["booster"]);
});

test("G1224: sem sugestão, a frase termina em \".\" e não há linha de chips", async () => {
  const html = await tela("xyzw", SEM_EXEMPLOS);
  assert.deepEqual(status(html), ["Confira a escrita."]);
  assert.equal(chips(html), undefined);
});

test("G1225: Em estoque agora logo depois dos chips, antes do WhatsApp e do Ver por tipo, com mt-8", async () => {
  for (const [term, catalog] of [["xyzw", COM_EXEMPLOS], ["xyzw", SEM_EXEMPLOS], ["booster xyzw", COM_EXEMPLOS]]) {
    const html = await tela(term, catalog);
    emOrdem(html, [`Não achamos “${term}”`, "Em estoque agora", "Está procurando algo específico?", "Ver por tipo"], term);
    if (chips(html)) emOrdem(html, ["Sugestões de busca", "Em estoque agora"], term);
    assert.match(html, /<section class="mt-8"><h2[^>]*>Em estoque agora/, term);
  }
});

test("G1225: só o número, sem carta, também mostra o Em estoque agora antes do WhatsApp", async () => {
  const html = await tela("999/165");
  assert.match(html, /Nenhuma carta em estoque com o número 999\/165/);
  emOrdem(html, ["Nenhuma carta em estoque", "Em estoque agora", "Está procurando algo específico?", "Ver por tipo"], "999/165");
});

test("G1224+G1225: presente com a frase do guia só para o leitor de tela, guia, prateleira, WhatsApp e Ver por tipo", async () => {
  const html = await tela("presente");
  const guia = "Procurando um presente? O guia mostra o que comprar por pessoa e por faixa de preço.";
  assert.match(html, new RegExp(`<p role="status" class="sr-only">${guia.replace(/[?.]/g, "\\$&")}</p>`));
  emOrdem(html, ["Não achamos “presente”", guia, "VER O GUIA DE PRESENTES", "Presentes de R$", "Está procurando algo específico?", "Ver por tipo"], "presente");
  assert.match(html, /<section class="mt-8"><h2 class="font-display mb-4 text-\[24px\] sm:text-\[28px\] [^"]*">Presentes de R\$/);
  assert.doesNotMatch(html, /Em estoque agora/);
});

test("G1224: no presente, \"Veja o que temos de:\" e o nome em chip; um status só", async () => {
  const catalog = catalogOf([...LIST, sealed("pacote-10", "(PT-BR) Pokémon Pacote Teste 10 Cartas", 60)]);
  const html = await tela("presente pokemon 10 anos", catalog);
  assert.deepEqual(status(html), ["Veja o que temos de:"]);
  assert.deepEqual(chips(html).links.map((l) => l[3]), ["pokemon"]);
  emOrdem(html, ["Veja o que temos de:", "Sugestões de busca", "VER O GUIA DE PRESENTES", "Está procurando algo específico?"], "presente pokemon");
  assert.match(html, /<p class="sr-only">Procurando um presente\?/);
});

test("G1224+G1225: \"até 50 reais\" fica como antes, com a lista do preço antes do WhatsApp e sem chips", async () => {
  const html = await tela("presente até 50 reais", SEM_EXEMPLOS);
  emOrdem(html, ["VER O GUIA DE PRESENTES", "Em estoque até", "PERGUNTAR NO WHATSAPP"], "até 50 reais");
  assert.doesNotMatch(html, /Em estoque agora|Presentes de R\$/);
});

test("ACEITE-675: em \"até 50 reais\" a frase do guia fica visível, com as classes da main (o 1º card não sobe)", async () => {
  const guia = "Procurando um presente\\? O guia mostra o que comprar por pessoa e por faixa de preço\\.";
  const html = await tela("presente até 50 reais", SEM_EXEMPLOS);
  assert.match(html, new RegExp(`<p role="status" class="mt-3 max-w-\\[680px\\] text-base leading-relaxed text-white">${guia}</p>`));
  assert.doesNotMatch(html, new RegExp(`class="sr-only">${guia}`));
  emOrdem(html, ["Procurando um presente", "VER O GUIA DE PRESENTES", "Em estoque até"], "até 50 reais");
  // As classes são as da main 1c50b0dd (NoResults.tsx:116-121): mesma altura, então o 1º card fica no mesmo y.
  // Sem a prateleira do preço, segue só para leitor de tela.
  const presente = await tela("presente", SEM_EXEMPLOS);
  assert.match(presente, new RegExp(`class="sr-only">${guia}`));
  assert.doesNotMatch(presente, /Em estoque até/);
});

test("G1224+G1225: compact só na prateleira de presente; o título de seção segue com 28 px", () => {
  const titulo = le("components/search/SearchTitle.tsx");
  assert.match(titulo, /compact \? "text-\[24px\] sm:text-\[28px\]" : "text-\[28px\]"/);
  assert.match(titulo, /export const SEARCH_CHIP =/);
  for (const arquivo of ["components/search/InStockNow.tsx", "components/search/NoResults.tsx", "components/search/UnderPrice.tsx", "components/search/Results.tsx"]) {
    assert.doesNotMatch(le(arquivo), /SectionTitle compact/, arquivo);
  }
  assert.match(le("components/search/GiftSearchShelf.tsx"), /<SectionTitle compact>/);
});

test("G1224: termo de 40 letras quebra dentro do chip, sem rolagem lateral", async () => {
  const longo = "a".repeat(40);
  const catalog = catalogOf([...LIST, sealed("longo", `Produto ${longo}`, 50)]);
  const html = await tela(`${longo} xyzw`, catalog);
  const c = chips(html);
  assert.deepEqual(c.links.map((l) => l[3]), [longo]);
  assert.match(c.links[0][1], /\bmax-w-full\b.*\bbreak-words\b/);
  assert.match(c.box, /\bflex-wrap\b/);
});
