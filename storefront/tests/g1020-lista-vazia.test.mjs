import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1020 (nota 2 do PRE-LAB da #489): a carta esgotada sem versão e sem grade, e a coleção só de
// esgotadas, levavam a /singles/<jogo> mesmo com o jogo sem nenhuma carta à venda, e a lista
// abria vazia. No catálogo de teste (catalogo-168a.json) isso acontece com o Riftbound: 0 cartas
// à venda e 172 esgotadas. Agora a lista de destino sempre tem carta: a do jogo, senão a de
// todos os jogos; sem carta nenhuma à venda, a caixa fica como antes, só com o WhatsApp.
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "@/lib/catalog") {
      return faz(
        "export const loadCatalog = async () => globalThis.catalogo1020;" +
          "export const scopeToGame = (c, g) => ({ singles: c.singles.filter((s) => s.game === g), games: [], navGames: [], sets: [], setLabels: {} });",
      );
    }
    if (spec === "next/navigation") {
      return faz(
        "const pare = (o) => { globalThis.saida1020 = o; throw new Error('parou'); };" +
          "export const notFound = () => pare({ status: 404 });" +
          "export const redirect = (to) => pare({ status: 307, to });" +
          "export const permanentRedirect = (to) => pare({ status: 308, to });" +
          "export const useRouter=()=>({push(){},refresh(){},replace(){}});" +
          "export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();",
      );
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

const { default: SetPage } = await import("../app/singles/[jogo]/colecao/[set]/page.tsx");
const { cardNext, cardsListPath, otherVersion } = await import("../lib/sold-out-next.ts");
const { relatedCards } = await import("../lib/related-cards.ts");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

// O catálogo de teste de verdade, como a loja lê.
process.env.STOREFRONT_API = "http://teste.local";
process.env.STOREFRONT_TOKEN = "teste";
const cru = readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8");
const fetchAntes = globalThis.fetch;
globalThis.fetch = async () => new Response(cru, { status: 200, headers: { "content-type": "application/json" } });
const { loadCatalog: lerDeVerdade } = await import("../lib/catalog.ts");
const catalogo = await lerDeVerdade();
globalThis.fetch = fetchAntes;

const aVenda = (g) => catalogo.singles.filter((s) => s.game === g);
const esgotadas = (g) => catalogo.soldOut.singles.filter((s) => s.game === g);

test("G1020: no catálogo de teste, o Riftbound tem esgotadas e nenhuma carta à venda", () => {
  assert.equal(aVenda("riftbound").length, 0);
  assert.ok(esgotadas("riftbound").length > 0);
  // Pokémon e One Piece têm carta à venda: para eles nada muda.
  assert.ok(aVenda("pokemon").length > 0 && aVenda("onepiece").length > 0);
});

test("G1020: a lista de destino é a do jogo, senão todos os jogos, senão nenhuma", () => {
  assert.equal(cardsListPath("pokemon", catalogo.singles), "/singles/pokemon");
  assert.equal(cardsListPath("onepiece", catalogo.singles), "/singles/onepiece");
  assert.equal(cardsListPath("riftbound", catalogo.singles), "/singles");
  assert.equal(cardsListPath("riftbound", []), undefined);
  assert.equal(cardsListPath("pokemon", []), undefined);
});

test("G1020: nenhuma esgotada do catálogo de teste leva a uma lista vazia", () => {
  const destinos = new Map();
  for (const item of catalogo.soldOut.singles) {
    const { versions, sameName, sameSet } = relatedCards(item, catalogo.singles);
    const firstGrid = sameName.length > 0 ? "a" : sameSet.length > 0 ? "b" : undefined;
    const next = cardNext(otherVersion(versions), firstGrid, cardsListPath(item.game, catalogo.singles));
    assert.ok(next, item.slug);
    if (next.href.startsWith("/singles")) {
      const jogo = next.href.split("/")[2];
      assert.ok(jogo ? aVenda(jogo).length > 0 : catalogo.singles.length > 0, `${item.slug} → ${next.href}`);
    }
    const chave = `${item.game} ${next.href.startsWith("#") ? "#grade" : next.href.replace(/^\/carta\/.*/, "/carta")}`;
    destinos.set(chave, (destinos.get(chave) ?? 0) + 1);
  }
  // O Riftbound sem grade vai a todos os jogos, e nunca a /singles/riftbound.
  assert.ok(destinos.get("riftbound /singles") > 0);
  assert.equal(destinos.get("riftbound /singles/riftbound"), undefined);
});

test("G1020: sem nenhuma carta à venda na loja, a esgotada fica só com o WhatsApp, como na main", () => {
  assert.equal(cardNext(undefined, undefined, cardsListPath("riftbound", [])), undefined);
  // Com grade ou versão, a lista não importa.
  assert.equal(cardNext(undefined, "grade", undefined).href, "#grade");
  const versao = { slug: "t-1", number: "1", condition: "NM", price: 10 };
  assert.equal(cardNext(versao, undefined, undefined).href, "/carta/t-1");
});

test("G1020: a página da carta passa a lista que tem carta", () => {
  assert.match(
    le("app/carta/[slug]/page.tsx"),
    /cardNext\(otherVersion\(versions\), firstGrid, cardsListPath\(item\.game, singles\)\)/,
  );
});

// A página da coleção roda de verdade, com um catálogo pequeno de teste.
const C = (o) => ({ kind: "single", language: "", condition: "NM", variant: "", price: 10, qty: 1, name: "Carta Teste", ...o });
const VENDE = C({ slug: "t-pal-1", game: "pokemon", set: "PAL", number: "1" });
const ESGOTADA_RB = C({ slug: "t-ogn-1", game: "riftbound", set: "OGN", number: "1", qty: 0, soldOut: true });
const ESGOTADA_SVI = C({ slug: "t-svi-1", game: "pokemon", set: "SVI", number: "1", qty: 0, soldOut: true });

async function abre(singles, jogo, set) {
  globalThis.catalogo1020 = {
    singles,
    sealed: [],
    accessories: [],
    games: [],
    soldOut: { singles: [ESGOTADA_RB, ESGOTADA_SVI], sealed: [], accessories: [] },
  };
  globalThis.saida1020 = undefined;
  try {
    await SetPage({ params: Promise.resolve({ jogo, set }) });
    return { status: 200 };
  } catch (e) {
    if (!globalThis.saida1020) {
      throw e;
    }
    return globalThis.saida1020;
  }
}

test("G1020: coleção só de esgotadas de um jogo sem carta à venda vai a todos os jogos", async () => {
  assert.deepEqual(await abre([VENDE], "riftbound", "ogn"), { status: 307, to: "/singles" });
  // O jogo com carta à venda segue indo à própria lista (G258).
  assert.deepEqual(await abre([VENDE], "pokemon", "svi"), { status: 307, to: "/singles/pokemon" });
  // Sem carta nenhuma à venda, 404 como na main. Sigla inventada segue 404.
  assert.deepEqual(await abre([], "riftbound", "ogn"), { status: 404 });
  assert.deepEqual(await abre([VENDE], "riftbound", "xyz"), { status: 404 });
});

// #489, nota da QA (design.md, "#490 item 7 + G1020 botão"): a 320 o rótulo quebra em 2 linhas.
// Só text-center: rótulo, altura de 48 px e fonte iguais.
test("G1020: PERGUNTAR NO WHATSAPP fica centralizado quando quebra, com o resto igual", () => {
  const caixa = le("components/product/SoldOutBox.tsx");
  const botao = caixa.match(/<a\s+ref=\{buttonRef\}[\s\S]*?className=\{`([^`]*)`\}\s*>\s*PERGUNTAR NO WHATSAPP\s*<\/a>/);
  assert.ok(botao, "botão do WhatsApp");
  const classes = botao[1].split(/\s+/);
  assert.ok(classes.includes("text-center"));
  for (const c of ["flex", "items-center", "justify-center", "font-pixel", "text-[11px]", "px-2", "min-w-[220px]"]) {
    assert.ok(classes.includes(c), c);
  }
  assert.ok(!classes.some((c) => /^(leading|h|text-(xs|sm|base))/.test(c)), botao[1]);
  assert.match(caixa, /const ask = next\s*\?\s*"mt-3 h-12 border-4 border-brand-soft text-brand-soft"/);
  assert.equal(caixa.match(/PERGUNTAR NO WHATSAPP/g).length, 1);
});
