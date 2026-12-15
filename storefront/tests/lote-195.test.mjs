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
