import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Lote 195: Riftbound visível no site (G630 a G632). Casos do Designer em review/design.md,
// rodada de 14/12 "comprador de Riftbound no computador".
const { onePerGame } = await import("../lib/sort.ts");

// G631 renderiza o menu fora do App Router: a navegação é de mentira e o .tsx passa pelo
// TypeScript, como no lote 194.
const NAVEGACAO =
  "data:text/javascript,export const useRouter=()=>({push(){},refresh(){},replace(){}});" +
  "export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();";
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/navigation") {
      return { url: NAVEGACAO, shortCircuit: true };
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
const renderizavel = async (p) => (await import(new URL(p, import.meta.url).href)).default;

const ler = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const nomes = (lista) => lista.map((p) => p.name);

test("G630: outros selados da home põem 1 de cada jogo, sem mudar quem já estava", () => {
  // A ordem de hoje: 4 One Piece na frente, a Radiance só depois.
  const hoje = [
    { game: "onepiece", name: "DP-12" },
    { game: "onepiece", name: "Box OP18" },
    { game: "onepiece", name: "Booster OP18" },
    { game: "onepiece", name: "Heroines" },
    { game: "onepiece", name: "Case OP18" },
    { game: "riftbound", name: "Box Radiance" },
    { game: "riftbound", name: "Vendetta" },
  ];
  assert.deepEqual(nomes(onePerGame(hoje, 4)), ["DP-12", "Box OP18", "Booster OP18", "Box Radiance"]);
  // Já com os dois jogos nos 4 primeiros, nada muda.
  const misto = [hoje[0], hoje[5], hoje[1], hoje[2], hoje[6]];
  assert.deepEqual(nomes(onePerGame(misto, 4)), ["DP-12", "Box Radiance", "Box OP18", "Booster OP18"]);
  // Um jogo só, ou menos de 4, fica como o slice de antes.
  assert.deepEqual(nomes(onePerGame(hoje.slice(0, 5), 4)), nomes(hoje.slice(0, 4)));
  assert.deepEqual(nomes(onePerGame(hoje.slice(4, 6), 4)), ["Case OP18", "Box Radiance"]);
  assert.deepEqual(onePerGame([], 4), []);
  // A home usa a regra só em "Outros selados": "Selados Pokémon" segue o slice.
  const home = ler("app/page.tsx");
  assert.match(home, /const otherSealed = onePerGame\(byFeatured\.filter\(\(s\) => s\.game !== "pokemon"\), 4\);/);
  assert.match(home, /const pokemonSealed = byFeatured\.filter\(\(s\) => s\.game === "pokemon"\)\.slice\(0, 8\);/);
});

test("G631: VER TUDO no topo do menu de cada jogo leva à página do jogo, e a trilha do selado também", async () => {
  const { GAME_HUBS, HUB_PATHS } = await import("../lib/game-hubs.ts");
  const esperado = { pokemon: "/pokemon-tcg", onepiece: "/one-piece-card-game", riftbound: "/riftbound" };
  assert.deepEqual(HUB_PATHS, esperado);
  for (const h of GAME_HUBS) {
    assert.equal(h.path, esperado[h.game], h.game);
    assert.ok(existsSync(new URL(`../app${h.path}/page.tsx`, import.meta.url)), h.path);
  }
  const TabBar = await renderizavel("../components/chrome/TabBar.tsx");
  const jogos = [
    { id: "pokemon", name: "Pokémon", graded: true },
    { id: "onepiece", name: "One Piece" },
    { id: "riftbound", name: "Riftbound" },
  ];
  const html = renderToStaticMarkup(createElement(TabBar, { games: jogos, showAccessories: true }));
  const menus = [...html.matchAll(/<div role="menu"[^>]*>(.*?)<\/div>/g)].map((m) =>
    [...m[1].matchAll(/href="([^"]+)"[^>]*>([^<]+)</g)].map((a) => `${a[2]} ${a[1]}`),
  );
  assert.deepEqual(menus, [
    ["VER TUDO /pokemon-tcg", "SINGLES /singles/pokemon", "SELADOS /selado/pokemon", "GRADUADAS /graduadas/pokemon"],
    ["VER TUDO /one-piece-card-game", "SINGLES /singles/onepiece", "SELADOS /selado/onepiece"],
    ["VER TUDO /riftbound", "SINGLES /singles/riftbound", "SELADOS /selado/riftbound"],
  ]);
  // O toque na aba segue indo para SINGLES.
  for (const j of jogos) {
    assert.match(html, new RegExp(`<a aria-haspopup="menu"[^>]*href="/singles/${j.id}">`));
  }
  // O menu do celular (aberto só no toque) tem o mesmo item no topo.
  const barra = ler("components/chrome/TabBar.tsx");
  assert.match(barra, /\{hub && \(\s*<MenuLink href=\{hub\} label="VER TUDO" onNavigate=\{\(\) => setMenu\(null\)\} \/>\s*\)\}\s*<MenuLink\s*href=\{`\/singles\/\$\{game\.id\}`\}/);
  // A trilha do selado: o nome do jogo leva à página do jogo; SELADOS segue na lista.
  const selado = ler("components/product/SealedDetailView.tsx").replace(/\s+/g, " ");
  assert.match(selado, /label: gamePixel\(item\.game, item\.gameLabel\), \/\/ [^\n]*? href: HUB_PATHS\[item\.game\] \?\? `\/singles\/\$\{item\.game\}`, \}, \{ label: "SELADOS", href: `\/selado\/\$\{item\.game\}` \}/);
});

test("G632: Mais relevantes na lista de um jogo abre com destaque e depois o maior preço, sem repetir nem pular carta", async () => {
  const { sortSingles, sortProducts } = await import("../lib/sort.ts");
  const { SINGLES_PAGE_SIZE } = await import("../lib/paging.ts");
  // A ordem de hoje no Riftbound: Ivern de R$ 1 na frente.
  const hoje = [
    { name: "Ivern", price: 100 },
    { name: "Aphelios", price: 100 },
    { name: "Jinx", price: 35000 },
    { name: "Kai'Sa", price: 8000, featured: true },
    { name: "Viktor", price: 35000 },
  ];
  assert.deepEqual(nomes(sortSingles(hoje, "relevancia", true)), ["Kai'Sa", "Jinx", "Viktor", "Ivern", "Aphelios"]);
  assert.deepEqual(nomes(hoje), ["Ivern", "Aphelios", "Jinx", "Kai'Sa", "Viktor"], "não mexe na lista do catálogo");
  // Fora da lista inteira de um jogo, ou em outra ordem, fica como antes.
  assert.deepEqual(sortSingles(hoje, "relevancia", false), sortProducts(hoje, "relevancia"));
  for (const ordem of ["menor-preco", "maior-preco", "novidades", "numero"]) {
    assert.deepEqual(sortSingles(hoje, ordem, true), sortProducts(hoje, ordem), ordem);
  }
  // As páginas são fatias da mesma fila: somadas, dão o total, sem carta repetida.
  for (const total of [316, 171, 154]) {
    const lista = Array.from({ length: total }, (_, i) => ({ name: `c${i}`, price: (i * 37) % 11 }));
    const fila = sortSingles(lista, "relevancia", true);
    const paginas = [];
    for (let p = 0; p * SINGLES_PAGE_SIZE < total; p++) {
      paginas.push(...fila.slice(p * SINGLES_PAGE_SIZE, (p + 1) * SINGLES_PAGE_SIZE));
    }
    assert.equal(paginas.length, total);
    assert.equal(new Set(nomes(paginas)).size, total);
  }
  const lista = ler("components/singles/SinglesBrowse.tsx");
  assert.match(lista, /const defaultSort = initialSet \? NUMBER_SORT : "relevancia";/);
});

test("G632: a ordem nova vale só na lista dos 3 jogos; /singles, /graduadas, coleção e busca seguem o catálogo", async () => {
  const SinglesBrowse = await renderizavel("../components/singles/SinglesBrowse.tsx");
  const { CartProvider } = await import("../lib/cart.tsx");
  // O catálogo chega do mais barato para o mais caro: a ordem nova inverte a lista.
  const carta = (game, n, price) => ({
    id: `${game}${n}`,
    slug: `${game}-${n}`,
    name: `Carta ${game} ${n}`,
    game,
    set: "ABC",
    setName: "Coleção ABC",
    number: `${n}/9`,
    condition: "NM",
    price,
    qty: 1,
    image: "",
  });
  const ordem = (props) => {
    const html = renderToStaticMarkup(
      createElement(CartProvider, null, createElement(SinglesBrowse, { games: [], navGames: [], ...props })),
    );
    const vistos = [...html.matchAll(/Carta [a-z]+ (\d)/g)].map((m) => m[1]);
    return [...new Set(vistos)].join("");
  };
  for (const game of ["pokemon", "onepiece", "riftbound"]) {
    const props = {
      catalog: [carta(game, 1, 100), carta(game, 2, 8000), carta(game, 3, 35000)],
      navGames: [{ id: game, label: game }],
      initialGame: game,
    };
    assert.equal(ordem({ ...props, basePath: `/singles/${game}` }), "321", `/singles/${game}`);
    assert.equal(ordem({ ...props, initialGame: null, basePath: "/singles" }), "123", "/singles");
    assert.equal(ordem({ ...props, basePath: `/graduadas/${game}` }), "123", `/graduadas/${game}`);
    assert.equal(ordem({ ...props, basePath: `/singles/${game}/colecao/abc`, initialSet: "ABC" }), "123", "coleção");
    assert.equal(ordem({ ...props, initialGame: null, searchTerm: "carta" }), "123", "busca");
  }
});
