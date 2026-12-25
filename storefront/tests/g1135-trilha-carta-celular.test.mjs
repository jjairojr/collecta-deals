import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1135: no celular, a trilha da carta deixa o nome da carta de fora (o h1 logo abaixo já diz),
// como o selado já faz. No computador a trilha fica igual, e o BreadcrumbList também. Catálogo inventado.

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/navigation") {
      return {
        url:
          "data:text/javascript,export const useRouter=()=>({push(){},refresh(){},replace(){},prefetch(){}});" +
          "export const usePathname=()=>'/carta/teste';export const useSearchParams=()=>new URLSearchParams();",
        shortCircuit: true,
      };
    }
    if (spec === "next/image") {
      return { url: "data:text/javascript,export default function Image(){return null}", shortCircuit: true };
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

const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { default: SingleDetailView } = await import("../components/product/SingleDetailView.tsx");
const { default: Breadcrumb } = await import("../components/ui/Breadcrumb.tsx");
const { CartProvider } = await import("../lib/cart.tsx");
const { cardSetHref, findSet, setLabel, setPath, setSlug, soldOutSetTarget } = await import("../lib/sets.ts");
const { cardTrailCrumbs, cardTrailJsonLd } = await import("../lib/card-trail.ts");
const { breadcrumbJsonLd } = await import("../lib/seo.ts");
const { pixelText } = await import("../lib/format.ts");
const { gamePixel } = await import("../lib/games.ts");

const carta = (extra = {}) => ({
  kind: "single",
  slug: "pikachu-teste-001",
  sku: "TESTE-001",
  game: "pokemon",
  gameLabel: "Pokémon",
  name: "Pikachu Teste",
  set: "TST",
  number: "001",
  condition: "NM",
  language: "",
  price: 1000,
  qty: 1,
  seller: { id: "collecta", name: "Collecta", rating: 5, sales: 1, ships: "24h" },
  offers: [],
  priceHistory: [],
  ...extra,
});

const SINGLES = [carta({ slug: "outra-tst-002", name: "Outra Teste", number: "002" })];
const SEM_COLECAO = carta({ slug: "raichu-zzz-010", name: "Raichu Teste", set: "ZZZ", number: "010", soldOut: true, qty: 0 });
const label = (item) => `${item.name} ${item.number}`;
const limpa = (html) => html.replace(/<!-- -->/g, "");
const trilha = (html) => html.match(/<nav aria-label="Trilha"[\s\S]*?<\/nav>/)[0];
const tela = (item, setHref) =>
  trilha(limpa(renderToStaticMarkup(createElement(CartProvider, null, createElement(SingleDetailView, { item, setHref })))));
// Cada nível da trilha: o span de fora, com a classe (ou nenhuma) e o texto.
const niveis = (html) =>
  [...html.matchAll(/<span( class="max-lg:hidden")?>(?:<span class="mx-1.5 text-faint">&gt;<\/span>)?(?:<a [^>]*>([^<]*)<\/a>|<span[^>]*>([^<]*)<\/span>)<\/span>/g)].map(
    (m) => ({ texto: m[2] ?? m[3], celular: !m[1] }),
  );

test("G1135.1: no celular a trilha da carta fica sem o nome; no computador, com ele", () => {
  const item = SINGLES[0];
  const href = cardSetHref(SINGLES, item.game, item.set);
  const crumbs = cardTrailCrumbs(item, href);
  assert.equal(crumbs.length, 3);
  assert.deepEqual(crumbs.map((c) => Boolean(c.desktopOnly)), [false, false, true]);
  assert.equal(crumbs[2].label, pixelText(item.name));
  assert.deepEqual(niveis(tela(item, href)), [
    { texto: gamePixel(item.game, item.gameLabel), celular: true },
    { texto: pixelText(item.set), celular: true },
    { texto: pixelText(item.name), celular: false },
  ]);
});

test("G1135.2: sem o nível da coleção, o nome também sai só no celular", () => {
  const href = cardSetHref(SINGLES, SEM_COLECAO.game, SEM_COLECAO.set);
  assert.equal(href, null);
  assert.deepEqual(niveis(tela(SEM_COLECAO, href)), [
    { texto: gamePixel(SEM_COLECAO.game, SEM_COLECAO.gameLabel), celular: true },
    { texto: pixelText(SEM_COLECAO.name), celular: false },
  ]);
});

test("G1135.3: o BreadcrumbList continua com o nome da carta no fim", () => {
  const item = SINGLES[0];
  const href = cardSetHref(SINGLES, item.game, item.set);
  const itens = breadcrumbJsonLd(cardTrailJsonLd(item, href, label(item))).itemListElement;
  assert.deepEqual(itens.map((i) => i.name), ["Collecta", "Pokémon", setLabel("pokemon", "TST"), "Outra Teste 002"]);
  assert.equal(itens[3].item, undefined);
});

test("G1135.4: a tela do selado segue como estava (nome só no computador)", () => {
  const vista = le("components/product/SealedDetailView.tsx");
  assert.equal(vista.match(/\{ label: pixelText\(item\.name\), desktopOnly: true \}/g)?.length, 2);
});
