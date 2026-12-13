import "./hooks.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

// Lote 164 (G526, Jairo 12/12/2026: "Fala isso na home na hora que a pessoa entrar para ela já saber",
// e depois "a faixa q eu digo n é no topo e sim aqui no hero"): um selo grande no hero da home, no
// lugar do "PLAYER 1 · READY", com o mínimo e a quantidade de boosters vindos do servidor.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") {
      return next("next/link.js", ctx);
    }
    if (spec === "next/image") {
      // Só a foto do mascote usa, e ela não entra nas contas daqui.
      return { url: "data:text/javascript,export default () => null", shortCircuit: true };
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

const regra = await import("../lib/free-shipping.ts");
const { default: HomeHero } = await import("../components/home/HomeHero.tsx");
const { default: FreeShippingSeal } = await import("../components/home/FreeShippingSeal.tsx");
const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement } = await import("react");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const texto = (html) => html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&");

const b30 = (qty) => ({ qty, name: "Pokémon Booster Coleção de 30 Anos Japonês" });
const FRASE = "Frete grátis a partir de R$ 300 ou com 3 boosters 30 Anos";

test("a frase do selo segue as duas regras do servidor, diz qual booster conta, e some sem nenhuma", () => {
  assert.equal(regra.freeShippingBanner(300, b30(3)), FRASE);
  assert.equal(regra.freeShippingBanner(450, b30(4)), "Frete grátis a partir de R$ 450 ou com 4 boosters 30 Anos");
  assert.equal(regra.freeShippingBanner(300, null), "Frete grátis a partir de R$ 300");
  assert.equal(regra.freeShippingBanner(300, b30(0)), "Frete grátis a partir de R$ 300");
  assert.equal(regra.freeShippingBanner(0, b30(3)), "Frete grátis com 3 boosters 30 Anos");
  assert.equal(regra.freeShippingBanner(0, null), null);
  assert.match(regra.freeShippingBanner(299.9, b30(3)), /^Frete grátis a partir de R\$\s299,90 ou com 3 boosters 30 Anos$/);
  // O nome curto sai do nome do booster no catálogo; outro booster, outro nome.
  assert.equal(regra.boosterShortName("Booster Coleção de 25 anos"), "25 Anos");
  assert.equal(
    regra.freeShippingBanner(300, { qty: 3, name: "Booster Coleção de 25 anos" }),
    "Frete grátis a partir de R$ 300 ou com 3 boosters 25 Anos",
  );
  // Sem "<n> Anos" no nome, o selo não promete frete para qualquer booster: fica só o valor.
  assert.equal(regra.boosterShortName("Booster Mega Evolução"), null);
  assert.equal(regra.freeShippingBanner(300, { qty: 3, name: "Booster Mega Evolução" }), "Frete grátis a partir de R$ 300");
  assert.equal(regra.freeShippingBanner(0, { qty: 3, name: "Booster Mega Evolução" }), null);
  // Nunca "levando N boosters" solto (designer, msg 3177).
  assert.doesNotMatch(regra.freeShippingBanner(300, b30(3)), /levando/);
});

test("com regra, o hero troca o PLAYER 1 pelo selo, que leva a /frete e diz a frase inteira", () => {
  const html = renderToStaticMarkup(createElement(HomeHero, { freeShipping: FRASE }));
  assert.doesNotMatch(html, /PLAYER 1/);
  const selo = /<a[^>]*data-selo-frete[^>]*>(.*?)<\/a>/.exec(html);
  assert.ok(selo, "o selo está no hero");
  assert.match(selo[0], /href="\/frete"/);
  assert.equal(texto(selo[1]), FRASE);
  // O resto do hero fica como estava.
  assert.match(html, /SUA COLEÇÃO/);
  assert.match(html, /EXPLORAR SINGLES/);
  assert.ok(html.indexOf("data-selo-frete") < html.indexOf("<h1"), "o selo vem antes do título");
});

test("sem nenhuma regra no servidor, volta o PLAYER 1 · READY e não há selo", () => {
  for (const props of [{ freeShipping: null }, {}, undefined]) {
    const html = renderToStaticMarkup(createElement(HomeHero, props));
    assert.match(html, /PLAYER 1 · READY/);
    assert.doesNotMatch(html, /data-selo-frete|Frete grátis/i);
  }
  // A página usa a mesma conta: sem regra, freeShippingBanner dá null.
  assert.equal(regra.freeShippingBanner(0, regra.boosterDealFor(null, [])), null);
});

test("o selo é texto de leitura: fonte do site em negrito, 16 px ou mais, sem pixel font", () => {
  const html = renderToStaticMarkup(createElement(FreeShippingSeal, { text: FRASE }));
  assert.doesNotMatch(html, /font-pixel/);
  const tamanhos = [...html.matchAll(/(?<![\w:-])text-\[(\d+)px\]/g)].map((m) => Number(m[1]));
  assert.ok(tamanhos.length >= 2);
  for (const t of tamanhos) {
    assert.ok(t >= 16, `${t}px`);
  }
  assert.match(html, /font-extrabold/);
  assert.match(html, /font-bold/);
  // Contorno e sombra dos selos da marca, fundo rosa.
  assert.match(html, /sticker/);
  assert.match(html, /bg-brand(?!-)/);
  assert.match(renderToStaticMarkup(createElement(FreeShippingSeal, { text: FRASE, tone: "soft" })), /bg-brand-soft/);
});

test("a home liga o selo no hero e no carrossel, com a frase do servidor", () => {
  const home = le("app/page.tsx");
  assert.match(
    home,
    /const freeShipping = freeShippingBanner\(\s*catalog\.freeShippingMinBRL,\s*boosterDealFor\(catalog\.freeShippingBooster, catalog\.sealed\),\s*\);/,
  );
  assert.match(home, /<HomeHero freeShipping=\{freeShipping\} \/>/);
  assert.match(home, /<HeroCarousel [^>]*freeShipping=\{freeShipping\}/);
  // No carrossel o selo fica parado em cima dos slides, fora da trilha que corre.
  const carrossel = le("components/home/HeroCarousel.tsx");
  const selo = carrossel.indexOf("<FreeShippingSeal");
  assert.ok(selo > 0 && selo < carrossel.indexOf("ref={trackRef}"), "antes da trilha dos slides");
  assert.match(carrossel, /\{freeShipping && \(/);
});

test("o topo volta a ser o da main: sem faixa fixa, frete no letreiro", () => {
  const layout = le("app/layout.tsx");
  assert.doesNotMatch(layout, /FreeShippingStrip/);
  assert.match(le("components/chrome/AnnouncementBar.tsx"), /freeShippingBarNote/);
});

test("o selo não tem valor fixo nem o teto: tudo vem do servidor", () => {
  for (const f of ["components/home/FreeShippingSeal.tsx", "components/home/HomeHero.tsx", "app/page.tsx"]) {
    assert.doesNotMatch(le(f), /R\$\s?\d|4\.400|PAC_MAX|30 Anos/, f);
  }
  const fonte = le("lib/free-shipping.ts");
  for (const nome of ["export function boosterShortName", "export function freeShippingBanner"]) {
    const inicio = fonte.indexOf(nome);
    assert.ok(inicio > 0, nome);
    const ajudante = fonte.slice(inicio, fonte.indexOf("\n}\n", inicio));
    assert.doesNotMatch(ajudante, /\d{2}|PAC_MAX|freeShippingRange|30 Anos/, nome);
  }
  for (const [min, qty] of [[300, 3], [600, 3], [4400, 2]]) {
    assert.doesNotMatch(regra.freeShippingBanner(min, b30(qty)), / a R\$|até|4\.400$/);
  }
});
