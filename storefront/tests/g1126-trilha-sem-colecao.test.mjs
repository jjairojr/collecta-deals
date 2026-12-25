import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1126: a carta cuja coleção não tem nenhuma carta à venda tira o nível da coleção da trilha
// visível e do BreadcrumbList, e vai direto a /singles/{jogo}. A regra é a mesma da página da
// coleção (findSet nas cartas à venda), e as duas trilhas saem da mesma conta. Catálogo inventado.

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

// À venda: uma carta da TST. Esgotadas: outra da TST e uma da ZZZ, que não tem carta à venda.
const SINGLES = [carta({ slug: "outra-tst-002", name: "Outra Teste", number: "002" })];
const VENDIDA = carta({ soldOut: true, qty: 0 });
const SEM_COLECAO = carta({ slug: "raichu-zzz-010", name: "Raichu Teste", set: "ZZZ", number: "010", soldOut: true, qty: 0 });
const SOLD_OUT = [VENDIDA, SEM_COLECAO];
const label = (item) => `${item.name} ${item.number}`;

// A trilha da main, escrita como estava antes da G1126.
const jsonLdDaMain = (item) => [
  { name: "Collecta", path: "/" },
  { name: item.gameLabel, path: `/singles/${item.game}` },
  { name: setLabel(item.game, item.set), path: setPath(item.game, item.set) },
  { name: label(item) },
];
const telaDaMain = (item) => [
  { label: gamePixel(item.game, item.gameLabel), href: `/singles/${item.game}` },
  { label: pixelText(item.set), href: setPath(item.game, item.set) },
  // G1135: o nome da carta sai da trilha no celular (desktopOnly); no computador, igual.
  { label: pixelText(item.name), desktopOnly: true },
];

const limpa = (html) => html.replace(/<!-- -->/g, "");
const trilha = (html) => html.match(/<nav aria-label="Trilha"[\s\S]*?<\/nav>/)[0];
const tela = (item, setHref) =>
  trilha(
    limpa(renderToStaticMarkup(createElement(CartProvider, null, createElement(SingleDetailView, { item, setHref })))),
  );
const ld = (item, setHref) => breadcrumbJsonLd(cardTrailJsonLd(item, setHref, label(item))).itemListElement;

test("G1126.1: coleção com carta à venda mantém os 4 níveis, igual à main, na tela e no JSON-LD", () => {
  for (const item of [SINGLES[0], VENDIDA]) {
    const href = cardSetHref(SINGLES, item.game, item.set);
    assert.equal(href, setPath("pokemon", "TST"));
    assert.deepEqual(cardTrailJsonLd(item, href, label(item)), jsonLdDaMain(item));
    assert.deepEqual(ld(item, href), breadcrumbJsonLd(jsonLdDaMain(item)).itemListElement);
    assert.equal(ld(item, href).length, 4);
    assert.deepEqual(cardTrailCrumbs(item, href), telaDaMain(item));
    const main = limpa(renderToStaticMarkup(createElement(Breadcrumb, { items: telaDaMain(item) })));
    assert.equal(tela(item, href), main);
    assert.match(tela(item, href), new RegExp(`href="${setPath("pokemon", "TST")}"`));
  }
});

test("G1126.2: coleção sem carta à venda fica sem o nível da coleção, na tela e no JSON-LD", () => {
  const href = cardSetHref(SINGLES, SEM_COLECAO.game, SEM_COLECAO.set);
  assert.equal(href, null);
  const itens = ld(SEM_COLECAO, href);
  assert.deepEqual(
    itens.map((i) => i.name),
    ["Collecta", "Pokémon", "Raichu Teste 010"],
  );
  assert.equal(itens.length, 3);
  assert.match(itens[1].item, /\/singles\/pokemon$/);
  assert.equal(itens[2].item, undefined);
  assert.equal(JSON.stringify(itens).includes("colecao"), false);
  const html = tela(SEM_COLECAO, href);
  assert.deepEqual(
    [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]),
    ["/singles/pokemon"],
  );
  assert.doesNotMatch(html, /ZZZ|colecao/);
  assert.match(html, /RAICHU TESTE/);
});

test("G1126.3: a trilha tira a coleção só quando a página dela redireciona, e as duas trilhas andam juntas", () => {
  for (const item of SOLD_OUT) {
    const slug = setSlug(item.set);
    // A conta da página /singles/{jogo}/colecao/{set}: sem a coleção nas cartas à venda e com
    // ela nas esgotadas, redireciona para /singles/{jogo}.
    const redireciona =
      !findSet(SINGLES.filter((s) => s.game === item.game), item.game, slug) &&
      soldOutSetTarget(SOLD_OUT, item.game, slug) === `/singles/${item.game}`;
    const href = cardSetHref(SINGLES, item.game, item.set);
    assert.equal(href === null, redireciona, item.set);
    const json = ld(item, href);
    const crumbs = cardTrailCrumbs(item, href);
    assert.equal(json.length, crumbs.length + 1);
    assert.deepEqual(
      json.slice(1, -1).map((i) => new URL(i.item).pathname),
      crumbs.slice(0, -1).map((c) => c.href),
    );
    assert.deepEqual(
      [...tela(item, href).matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]),
      crumbs.slice(0, -1).map((c) => c.href),
    );
  }
});

test("G1126.4: a página da carta faz a conta uma vez e manda o mesmo link às duas trilhas", () => {
  const pagina = le("app/carta/[slug]/page.tsx");
  assert.equal(pagina.match(/cardSetHref\(/g)?.length, 1);
  assert.match(pagina, /const setHref = cardSetHref\(singles, item\.game, item\.set\);/);
  assert.match(pagina, /breadcrumbJsonLd\(cardTrailJsonLd\(item, setHref, cardLabel\(item\)\)\)/);
  assert.match(pagina, /<SingleDetailView[\s\S]*?setHref=\{setHref\}[\s\S]*?\/>/);
  assert.doesNotMatch(pagina, /breadcrumbJsonLd\(\[/);
  const vista = le("components/product/SingleDetailView.tsx");
  assert.match(vista, /<Breadcrumb items=\{cardTrailCrumbs\(item, setHref\)\} \/>/);
  assert.doesNotMatch(vista, /setPath/);
  // A página da coleção decide pela mesma busca nas cartas à venda.
  assert.match(le("app/singles/[jogo]/colecao/[set]/page.tsx"), /const found = findSet\(scope\.singles, jogo, set\);/);
  assert.match(le("lib/sets.ts"), /return findSet\(singles, game, setSlug\(code\)\) \? setPath\(game, code\) : null;/);
});
