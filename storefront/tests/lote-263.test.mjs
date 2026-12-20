import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 263 (E269, G764): o booster 30 Anos JP mostra "Booster Avulso Pokémon 30 Anos Japonês
// (30th Celebration M6a)" no <title>, no h1, no cartão, no JSON-LD e no link das vizinhas (G553).
// O nome do catálogo continua no SKU, no carrinho, no feed e no resto. O catálogo é o recorte
// público do lote 168a, sem dado de cliente.
process.env.STOREFRONT_API = "https://collecta-deals-production.up.railway.app";
process.env.STOREFRONT_TOKEN = "teste";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link" || spec === "next/image") {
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

const catalogo = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  if (u.pathname === "/api/storefront") {
    return new Response(JSON.stringify(catalogo), { headers: { "content-type": "application/json" } });
  }
  return new Response("", { status: 404 });
};

const { BOOSTER_30_JP_NAME, shownName, shownTitle } = await import("../lib/display-names.ts");
const { loadCatalog } = await import("../lib/catalog.ts");
const { sealedProductJsonLd } = await import("../lib/seo.ts");
const { sealedLinkName } = await import("../lib/sealed-links.ts");
const { sealedToCartLine } = await import("../lib/cart-lines.ts");
const { sealedItem } = await import("../lib/analytics.ts");
const { buildFeed } = await import("../lib/feed.ts");
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { default: SealedCard } = await import("../components/SealedCard.tsx");

const NOVO = "Booster Avulso Pokémon 30 Anos Japonês (30th Celebration M6a)";
const CATALOGO = "Booster coleção de 30 Anos Japonês";
const SKU = "sealed|pokemon|booster coleção de 30 anos japonês|||";
const SLUG = "pokemon-30th-booster-jp";

const { sealed } = await loadCatalog();
const booster = sealed.find((s) => s.slug === SLUG);
const caixa = sealed.find((s) => s.slug === "pokemon-30th-jap-booster-box");
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("o texto mora numa constante só, com o texto aprovado pelo CEO", () => {
  assert.equal(BOOSTER_30_JP_NAME, NOVO);
  assert.ok(booster && caixa, "booster e caixa no recorte");
  assert.equal(booster.name, CATALOGO);
});

test("1. o nome novo aparece no título, no h1, no cartão, no JSON-LD e no link das vizinhas", () => {
  assert.equal(shownTitle(booster), NOVO);
  const pagina = read("app/selado/[slug]/page.tsx");
  assert.match(pagina, /title: `\$\{shownTitle\(item\)\} · \$\{item\.gameLabel\}`/);
  assert.match(pagina, /\{ name: shownName\(item\) \},\n\s*\]\)\}/, "fim da trilha do JSON-LD");

  const view = read("components/product/SealedDetailView.tsx");
  const h1 = view.slice(view.indexOf("<h1"), view.indexOf("</h1>"));
  assert.match(h1, /\{shownName\(item\)\}/);
  assert.match(h1, /shownName\(item\)\.length >= LONG_NAME/, "o tamanho do h1 conta o nome mostrado");

  const cartao = renderToStaticMarkup(createElement(SealedCard, { item: booster }));
  assert.match(cartao, new RegExp(`<h3[^>]*>${NOVO.replace(/[()]/g, "\\$&")}</h3>`));

  assert.equal(sealedProductJsonLd(booster).name, NOVO);
  assert.equal(sealedLinkName(booster), NOVO);
});

test("2. o SKU e o carrinho continuam com o nome do catálogo", () => {
  assert.equal(booster.sku, SKU);
  const linha = sealedToCartLine(booster, booster.qty);
  assert.equal(linha.sku, SKU);
  assert.equal(linha.name, CATALOGO);
  assert.equal(sealedItem(booster).item_name, CATALOGO, "analytics igual");
  assert.equal(sealedProductJsonLd(booster).sku, sealedProductJsonLd({ ...booster, name: "x" }).sku);
});

test("3. o feed segue igual: o título sai do nome do catálogo", async () => {
  const feed = await buildFeed();
  const item = feed.find((i) => i.link?.endsWith(`/selado/${SLUG}`) || i.id === SLUG);
  assert.ok(item, "booster no feed");
  assert.doesNotMatch(item.title, /Avulso|M6a|30th/);
  assert.match(item.title, /30 Anos Japonês/);
  assert.doesNotMatch(read("lib/feed.ts"), /display-names|shownName|shownTitle/);
});

test("4. outro produto não muda", () => {
  assert.equal(shownName(caixa), caixa.name);
  assert.equal(shownTitle(caixa), caixa.headline ?? caixa.name);
  assert.equal(sealedProductJsonLd(caixa).name, caixa.name);
  assert.equal(sealedLinkName(caixa), caixa.headline ?? caixa.name);
  const cartao = renderToStaticMarkup(createElement(SealedCard, { item: caixa }));
  assert.match(cartao, new RegExp(`<h3[^>]*>${caixa.name}</h3>`));
  for (const s of sealed.filter((x) => x.slug !== SLUG)) {
    assert.equal(shownName(s), s.name, s.slug);
  }
});

test("5. o link não muda", () => {
  assert.equal(booster.slug, SLUG);
  const cartao = renderToStaticMarkup(createElement(SealedCard, { item: booster }));
  assert.match(cartao, new RegExp(`href="/selado/${SLUG}"`));
  assert.match(JSON.stringify(sealedProductJsonLd(booster)), new RegExp(`/selado/${SLUG}"`));
  assert.match(read("app/selado/[slug]/page.tsx"), /canonical: `\/selado\/\$\{slug\}`/);
});
