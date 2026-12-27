import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1359: "booster barato" busca o booster e abre do menor preço; "barato" sozinho e "pokemon
// barato" seguem no guia de presentes (G1068). G1362: "troca" e "devolução" mostram a política
// de devolução no topo, com o texto que já está na página dela, e "pacote" acha o booster
// avulso como "pacotinho". Catálogo inventado; a página de busca de verdade, com o catálogo trocado.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "@/lib/catalog") {
      return {
        url: "data:text/javascript,export const loadCatalog=async()=>globalThis.__g1359Catalog;",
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

const { cheapSearch, isGiftSearch, isReturnSearch, searchCatalog } = await import("../lib/search.ts");
const { RETURN_LINK_LABEL, RETURN_POLICY_PATH, RETURN_POLICY_SUMMARY, RETURN_POLICY_TITLE } = await import(
  "../lib/return-line.ts"
);
const { brl } = await import("../lib/format.ts");
const { default: SearchPage } = await import("../app/buscar/page.tsx");
const { metadata: policyMeta } = await import("../app/politica-de-devolucao/page.tsx");
const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement } = await import("react");
const { CartProvider } = await import("../lib/cart.tsx");

const sealed = (slug, name, reais, extra = {}) => ({
  kind: "sealed", slug, sku: slug, game: "pokemon", gameLabel: "Pokémon", set: "", language: "Português", qty: 2,
  name, price: Math.round(reais * 100), ...extra,
});
let n = 0;
const single = (name, reais) => ({
  kind: "single", slug: `c${++n}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, sku: `s${n}`,
  game: "pokemon", gameLabel: "Pokémon", name, set: "MEW", number: String(n).padStart(3, "0"), condition: "NM",
  language: "EN", price: Math.round(reais * 100), qty: 1,
});

// Nomes inventados, no formato do ar, e fora da ordem de preço. O Blister Unitário é o booster
// de R$ 10,90 de Reinado Delta; a Booster Box não é booster avulso.
const BOOSTERS = [
  sealed("booster-30-jp", "Booster coleção de 30 Anos Japonês", 55.9),
  sealed("box-op18", "Booster Box One Piece OP18 The Dominance of God", 800, { game: "onepiece", gameLabel: "One Piece" }),
  sealed("blister-reinado", "Blister Unitário - Megaevolução 6 - Reinado Delta", 10.9),
  sealed("booster-op18", "Booster One Piece OP18 The Dominance of God", 35, { game: "onepiece", gameLabel: "One Piece" }),
  sealed("booster-esmeralda", "Booster Teste Esmeralda", 22.9),
  sealed("combo-pacotes", "Combo de Pacotes de Booster - Teste", 60),
];
// A prateleira do guia de presentes (R$ 60 a R$ 125), para "pokemon barato".
const GIFTS = [
  sealed("mini-lata", "(PT-BR) Mini Lata - Celebração de 30 Anos", 90),
  sealed("baralho-umbreon", "(PT-BR) Baralho Batalha Umbreon", 110),
  sealed("box-darkrai", "(PT-BR) Box Mega Forças Mega Darkrai", 119.9),
];
const CARDS = [single("Pikachu Teste", 40), single("Charizard Teste", 5.5), single("Mew Teste", 12)];
const catalogOf = (sealedList, singles = [], accessories = []) => ({
  sealed: sealedList,
  singles,
  accessories,
  soldOut: { singles: [], sealed: [], accessories: [] },
  redirects: new Map(),
  games: [],
  navGames: [],
  live: false,
});
const CATALOG = catalogOf([...BOOSTERS, ...GIFTS]);

async function tela(term, catalog = CATALOG, extra = {}) {
  globalThis.__g1359Catalog = catalog;
  const tree = await SearchPage({ searchParams: Promise.resolve({ q: term, ...extra }) });
  // A lista de cartas tem o botão do carrinho.
  return renderToStaticMarkup(createElement(CartProvider, null, tree)).replace(/<!-- -->/g, "");
}
const texto = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const selados = (html) => [...new Set([...html.matchAll(/href="\/selado\/([^"/?#]+)"/g)].map((m) => m[1]))];
const cartas = (html) => [...new Set([...html.matchAll(/href="\/carta\/([^"/?#]+)"/g)].map((m) => m[1]))];
const byPrice = (list) => [...list].sort((a, b) => a.price - b.price).map((p) => p.slug);
const ativo = (html) => [...html.matchAll(/aria-pressed="true"[^>]*>([^<]+)</g)].map((m) => m[1]);

test("G1359.1 com nome de produto, o barato sai do termo; sem ele, fica a busca de presente", () => {
  for (const [term, want] of [
    ["booster barato", "booster"],
    ["Booster Barato", "booster"],
    ["booster mais barato", "booster"],
    ["boosters baratos", "boosters"],
    ["pacote barato pokemon", "pacote pokemon"],
    ["carta barata", "carta"],
    ["etb barata", "etb"],
    ["barato booster one piece", "booster one piece"],
  ]) {
    assert.equal(cheapSearch(term), want, term);
  }
  for (const term of ["barato", "pokemon barato", "booster", "presente barato", "baratissimo booster", "booster superbarato"]) {
    assert.equal(cheapSearch(term), undefined, term);
  }
  // "pokemon barato" segue de presente (G1068).
  assert.equal(isGiftSearch("pokemon barato"), true);
});

test("G1359.2 booster barato lista do menor preço, o de R$ 10,90 em 1º, sem o guia", async () => {
  assert.equal(searchCatalog(CATALOG, "booster barato").total, 0, "a busca inteira não acha nada");
  const html = await tela("booster barato");
  const boosters = searchCatalog(CATALOG, "booster").sealed;
  assert.deepEqual(selados(html), byPrice(boosters));
  assert.equal(selados(html)[0], "blister-reinado");
  assert.match(html, new RegExp(brl(1090).replace(/[$]/g, "\\$")), "o preço é o do produto");
  assert.deepEqual(ativo(html), ["Menor preço"]);
  assert.match(texto(html), /“booster barato”/);
  assert.doesNotMatch(html, /Não achamos|VER O GUIA DE PRESENTES|Presentes de/);
  // A Booster Box também entra, no fim: a busca é a do "booster".
  assert.equal(selados(html).at(-1), "box-op18");
  // Quem pede "Mais relevantes" tem a ordem da busca "booster".
  const rel = await tela("booster barato", CATALOG, { ordem: "relevancia" });
  assert.deepEqual(selados(rel), boosters.map((s) => s.slug));
  assert.deepEqual(ativo(rel), ["Mais relevantes"]);
});

test("G1359.3 sem barato, booster fica na ordem de hoje", async () => {
  const html = await tela("booster");
  assert.deepEqual(selados(html), searchCatalog(CATALOG, "booster").sealed.map((s) => s.slug));
  assert.notDeepEqual(selados(html), byPrice(searchCatalog(CATALOG, "booster").sealed));
  assert.deepEqual(ativo(html), ["Mais relevantes"]);
});

test("G1359.4 no Tudo e nas cartas, o barato também abre do menor preço", async () => {
  const porta = { ...sealed("porta-booster", "Porta Booster Teste", 15), kind: "accessory", game: "acessorios" };
  const mixed = catalogOf([...BOOSTERS, ...GIFTS], [], [porta]);
  const html = await tela("booster barato", mixed);
  const boosters = searchCatalog(mixed, "booster").sealed;
  assert.equal(searchCatalog(mixed, "booster").order.length, 2, "selado e acessório: abre no Tudo");
  assert.deepEqual(selados(html).slice(0, 4), byPrice(boosters).slice(0, 4));
  const cards = await tela("carta barata", catalogOf(GIFTS, CARDS));
  assert.deepEqual(cartas(cards), byPrice(CARDS));
  assert.notDeepEqual(cartas(await tela("carta", catalogOf(GIFTS, CARDS))), byPrice(CARDS));
});

test("G1359.5 barato sozinho, pokemon barato e booster barato sem booster seguem no guia", async () => {
  for (const [term, catalog] of [
    ["barato", CATALOG],
    ["pokemon barato", CATALOG],
    ["booster barato", catalogOf(GIFTS)],
  ]) {
    const html = await tela(term, catalog);
    assert.match(texto(html), new RegExp(`Não achamos “${term}”`), term);
    assert.match(html, /VER O GUIA DE PRESENTES/, term);
    assert.doesNotMatch(html, /politica-de-devolucao/, term);
  }
  // Booster só esgotado: sem o "barato" a busca não acha nada em estoque, e fica a de hoje (o guia),
  // sem a lista de esgotados do "booster".
  const gone = { ...catalogOf(GIFTS), soldOut: { singles: [], sealed: [sealed("b-gone", "Booster Esgotado Teste", 20, { qty: 0, soldOut: true })], accessories: [] } };
  assert.equal(searchCatalog(gone, "booster").soldOut.length, 1);
  const html = await tela("booster barato", gone);
  assert.match(html, /VER O GUIA DE PRESENTES/);
  assert.doesNotMatch(html, /b-gone/);
});

test("G1362.1 pacote acha o booster avulso, como pacotinho, sem a Booster Box", () => {
  const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
  const real = {
    singles: raw.singles.map((s) => ({ kind: "single", set: "", language: "", ...s })),
    sealed: raw.sealed.map((s) => ({ kind: "sealed", set: "", ...s })),
    accessories: raw.accessories.map((s) => ({ kind: "accessory", game: "acessorios", set: "", ...s })),
    soldOut: { singles: [], sealed: [], accessories: [] },
  };
  const names = (term) => searchCatalog(real, term).sealed.map((p) => p.name);
  const pacote = names("pacote");
  for (const nome of names("pacotinho")) {
    assert.ok(pacote.includes(nome), nome);
  }
  // Os combos com "Pacotes" no nome seguem.
  assert.ok(pacote.includes("Combo de Pacotes - Celebração de 30 Anos"));
  for (const nome of pacote) {
    assert.doesNotMatch(nome, /booster box|display|case/i, nome);
  }
  assert.ok(names("pacotes").includes("Booster One Piece OP18 The Dominance of God"));
});

test("G1362.2 troca e devolução mostram a política no topo, sem o guia de presentes", async () => {
  for (const term of ["troca", "Trocar", "trocas", "devolução", "devolver", "devolucoes", "trocar presente"]) {
    assert.equal(isReturnSearch(term), true, term);
    const html = await tela(term);
    const top = html.indexOf(`href="${RETURN_POLICY_PATH}"`);
    assert.ok(top > 0, term);
    assert.ok(top < html.indexOf("Está procurando algo específico?"), `${term}: no topo`);
    assert.match(texto(html), new RegExp(`${RETURN_POLICY_SUMMARY.replace(/[.()]/g, "\\$&")} ${RETURN_LINK_LABEL}`), term);
    assert.doesNotMatch(html, /VER O GUIA DE PRESENTES|Presentes de|Confira a escrita/, term);
  }
  for (const term of ["trocador", "destroca", "xyzabc", "booster", "presente"]) {
    assert.equal(isReturnSearch(term), false, term);
  }
  assert.doesNotMatch(await tela("xyzabc"), /politica-de-devolucao/);
});

test("G1362.3 o texto é o que já está na página da política", () => {
  assert.equal(policyMeta.title, RETURN_POLICY_TITLE);
  assert.equal(policyMeta.description, RETURN_POLICY_SUMMARY);
  assert.equal(RETURN_POLICY_TITLE, "Política de devolução e trocas");
  assert.equal(
    RETURN_POLICY_SUMMARY,
    "Devoluções, trocas e estornos na Collecta: 7 dias de arrependimento pelo CDC, produto com defeito ou diferente do anunciado, e como pedir pelo WhatsApp.",
  );
  assert.equal(RETURN_LINK_LABEL, "Ver a política");
  const page = readFileSync(new URL("../app/politica-de-devolucao/page.tsx", import.meta.url), "utf8");
  assert.ok(page.includes(`title="${RETURN_POLICY_TITLE}"`), "o título da página");
});
