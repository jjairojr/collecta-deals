import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 247 (design.md, "Becos sem saída no celular (15/12)"). Item 2, G258: a coleção que só
// existe entre as esgotadas abre a lista do jogo, por redirecionamento temporário, e não 404.
// A página da coleção roda de verdade, com o catálogo e a navegação do Next trocados.
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "@/lib/catalog") {
      return faz(
        "export const loadCatalog = async () => globalThis.catalogo247;" +
          "export const scopeToGame = (c, g) => ({ singles: c.singles.filter((s) => s.game === g), games: [], navGames: [], sets: [], setLabels: {} });",
      );
    }
    if (spec === "next/navigation") {
      return faz(
        "const pare = (o) => { globalThis.saida247 = o; throw new Error('parou'); };" +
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
const { soldOutSetTarget } = await import("../lib/sets.ts");

// Cartas de teste, com nome e preço de teste. Nada do estoque real.
const C = (o) => ({ kind: "single", language: "", condition: "NM", variant: "", price: 10, qty: 1, name: "Carta Teste", ...o });
const VENDE = C({ slug: "t-pal-1", game: "pokemon", set: "PAL", number: "1" });
const VENDE_OP = C({ slug: "t-op01-1", game: "onepiece", set: "OP01", number: "OP01-001" });
const SO_ESGOTADA = C({ slug: "t-svi-1", game: "pokemon", set: "SVI", number: "1", qty: 0, soldOut: true });
const ESGOTADA_OP = C({ slug: "t-st31-1", game: "onepiece", set: "ST31", number: "ST31-001", qty: 0, soldOut: true });
const ESGOTADA_PAL = C({ slug: "t-pal-2", game: "pokemon", set: "PAL", number: "2", qty: 0, soldOut: true });

globalThis.catalogo247 = {
  singles: [VENDE, VENDE_OP],
  sealed: [],
  accessories: [],
  games: [],
  soldOut: { singles: [SO_ESGOTADA, ESGOTADA_OP, ESGOTADA_PAL], sealed: [], accessories: [] },
};

async function abre(jogo, set) {
  globalThis.saida247 = undefined;
  try {
    await SetPage({ params: Promise.resolve({ jogo, set }) });
    return { status: 200 };
  } catch (e) {
    if (!globalThis.saida247) {
      throw e;
    }
    return globalThis.saida247;
  }
}

test("G258: coleção só com esgotadas leva à lista do jogo, por redirecionamento temporário", async () => {
  assert.deepEqual(await abre("pokemon", "svi"), { status: 307, to: "/singles/pokemon" });
  assert.deepEqual(await abre("onepiece", "st31"), { status: 307, to: "/singles/onepiece" });
});

test("G258: sigla inventada segue 404, e a esgotada de outro jogo também", async () => {
  assert.deepEqual(await abre("pokemon", "xyz"), { status: 404 });
  // SVI é Pokémon: no endereço do One Piece ela não existe.
  assert.deepEqual(await abre("onepiece", "svi"), { status: 404 });
  assert.deepEqual(await abre("lorcanax", "svi"), { status: 404 });
});

test("G258: coleção com carta à venda não muda", async () => {
  // PAL tem uma à venda e uma esgotada: abre a coleção, sem redirecionar.
  assert.deepEqual(await abre("pokemon", "pal"), { status: 200 });
  assert.deepEqual(await abre("onepiece", "op01"), { status: 200 });
});

test("G258: a regra sozinha, com a sigla em qualquer grafia do endereço", () => {
  assert.equal(soldOutSetTarget([SO_ESGOTADA], "pokemon", "svi"), "/singles/pokemon");
  assert.equal(soldOutSetTarget([SO_ESGOTADA], "pokemon", "sv"), null);
  assert.equal(soldOutSetTarget([], "pokemon", "svi"), null);
});
