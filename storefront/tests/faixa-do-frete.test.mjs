import "./hooks.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

// Lote 164 (G526, Jairo 12/12/2026: "Fala isso na home na hora que a pessoa entrar para ela já saber",
// "a faixa q eu digo n é no topo e sim aqui no hero" e "na pagina de cada produto deve ter algo falando
// que frete acima de 300 reais é grátis"): um selo no hero da home, no lugar do "PLAYER 1 · READY", e uma
// linha-selo em toda página de produto, as duas com o mínimo do servidor. Sem boosters: a regra dos
// 3 boosters saiu do site e do servidor (CEO, 12/12/2026).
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

const { default: FreeShippingLine } = await import("../components/product/FreeShippingLine.tsx");
// Lote 167 (G547): o texto curto, "no Pix" no fim (o detalhe da opção mais barata fica no /frete).
const FRASE = "Frete grátis a partir de R$\u00a0300 (valor no Pix)";
const SEM_BOOSTER = /booster|leve \d|quero \d|\d+ anos/i;

test("a frase do selo é só o mínimo do servidor, sem boosters, e some sem mínimo", () => {
  assert.equal(regra.freeShippingBanner(300), FRASE);
  assert.equal(regra.freeShippingBanner(450), "Frete grátis a partir de R$\u00a0450 (valor no Pix)");
  assert.match(regra.freeShippingBanner(299.9), /^Frete grátis a partir de R\$\s299,90 \(valor no Pix\)$/);
  assert.equal(regra.freeShippingBanner(0), null);
  assert.equal(regra.freeShippingBanner(-1), null);
  // A regra dos boosters não existe mais no selo: nem com os campos do servidor.
  assert.equal(regra.freeShippingBanner.length, 1);
  assert.equal(regra.boosterShortName, undefined);
  assert.doesNotMatch(regra.freeShippingBanner(300), SEM_BOOSTER);
});

test("linha do produto: mesma frase em QUALQUER preço, inclusive R$ 9.000; some só sem mínimo", () => {
  // Jairo (13/12/2026, via CEO): frete grátis em qualquer carrinho a partir do mínimo, sem teto.
  // A trava do #228 (sem linha acima do antigo teto) saiu com o #226 no servidor.
  assert.equal(regra.productFreeShippingLine.length, 1, "não depende do preço");
  assert.equal(regra.productFreeShippingLine(300), FRASE);
  assert.equal(regra.abovePacLimit, undefined, "a trava não existe mais");
  // Sem regra no servidor, nenhuma página mostra a linha.
  assert.equal(regra.productFreeShippingLine(0), null);
  assert.equal(regra.productFreeShippingLine(-1), null);
});

test("Charizard/Case de R$ 9.000: a página monta a linha (o checkout dá a opção mais barata grátis)", () => {
  // A conta da página é a mesma do carrinho: de R$ 300 para cima, grátis, sem teto.
  for (const cents of [30000, 440001, 900000, 5000000]) {
    assert.equal(regra.cartFreeShipping(300, cents), "free", String(cents));
    assert.ok(regra.shipsFree(300, cents), String(cents));
  }
  // O selado chama a linha só com o mínimo. A carta passa também o Pix (G1120: "nesta carta").
  assert.match(le("components/product/SealedDetailView.tsx"), /const freeShipping = productFreeShippingLine\(freeShippingMinBRL\);/);
  assert.match(le("components/product/SingleDetailView.tsx"), /const freeShipping = singleFreeShippingLine\(freeShippingMinBRL, item\.price\);/);
  const html = renderToStaticMarkup(createElement(FreeShippingLine, { text: regra.productFreeShippingLine(300) }));
  assert.equal(texto(/<a[^>]*data-linha-frete[^>]*>(.*?)<\/a>/.exec(html)[1]), "Frete grátis a partir de R$\u00a0300 (valor no Pix) ›");
});

test("a linha-selo é o selo menor: leva a /frete, 15 px negrito, borda e sombra de 3 px, largura do texto", () => {
  const html = renderToStaticMarkup(createElement(FreeShippingLine, { text: FRASE }));
  const linha = /<a[^>]*data-linha-frete[^>]*>(.*?)<\/a>/.exec(html);
  assert.ok(linha, "a linha é um link");
  assert.match(linha[0], /href="\/frete"/);
  assert.equal(texto(linha[1]), "Frete grátis a partir de R$\u00a0300 (valor no Pix) ›");
  assert.match(html, /aria-hidden="true"> ›/, "a seta é só visual");
  assert.match(html, /text-\[15px\]/);
  assert.match(html, /font-bold/);
  assert.match(html, /font-extrabold uppercase/, "FRETE GRÁTIS em caixa alta");
  assert.match(html, /border-\[3px\]!/);
  assert.match(html, /--sh:3px/);
  assert.match(html, /w-fit/);
  assert.match(html, /bg-brand(?!-)/);
  assert.doesNotMatch(html, /font-pixel|R\$ 4\.400|até/);
});

test("na carta e no slab a linha é escura, para não parecer o ADICIONAR rosa (P2 da Designer)", () => {
  const html = renderToStaticMarkup(createElement(FreeShippingLine, { text: FRASE, tone: "escuro" }));
  const linha = /<a[^>]*data-linha-frete[^>]*>(.*?)<\/a>/.exec(html);
  assert.ok(linha);
  assert.match(linha[0], /href="\/frete"/);
  assert.match(linha[0], /data-tom="escuro"/);
  assert.equal(texto(linha[1]), "Frete grátis a partir de R$\u00a0300 (valor no Pix) ›", "mesmo texto");
  for (const classe of ["bg-outline", "border-[3px]", "border-brand", "text-white", "shadow-[3px_3px_0_#F6559B]", "text-[15px]", "font-bold", "w-fit"]) {
    assert.ok(html.includes(classe), classe);
  }
  assert.match(html, /font-extrabold uppercase text-brand-soft">Frete grátis/);
  // Sem o .sticker: a borda e a sombra pretas dele venceriam as rosa.
  assert.doesNotMatch(html, /sticker|bg-brand(?!-)/);
  // Só a carta e o slab usam a escura; selado, booster e acessório seguem rosa.
  assert.match(le("components/product/SingleDetailView.tsx"), /<FreeShippingLine text=\{freeShipping\} tone="escuro" \/>/);
  assert.doesNotMatch(le("components/product/SealedDetailView.tsx"), /tone="escuro"/);
});

test("a linha entra nas páginas de produto, depois das parcelas e antes do botão e da caixa Entrega", () => {
  // Carta avulsa e slab PSA: SingleDetailView. Selado, booster e acessório: SealedDetailView.
  const carta = le("components/product/SingleDetailView.tsx");
  assert.match(carta, /const freeShipping = singleFreeShippingLine\(freeShippingMinBRL, item\.price\);/);
  const naCarta = carta.indexOf("<FreeShippingLine");
  assert.ok(naCarta > carta.indexOf("no cartão"), "depois das parcelas");
  assert.ok(naCarta < carta.indexOf("<FreeShippingNote"), "antes da caixa Entrega");
  assert.ok(naCarta < carta.indexOf('aria-label="Adicionar ao carrinho"'), "antes do botão");
  // Fora do bloco que desce no celular (max-lg:order-1): fica colada no preço.
  assert.doesNotMatch(carta.slice(carta.lastIndexOf("<div", naCarta), naCarta), /order-1/);

  const selado = le("components/product/SealedDetailView.tsx");
  assert.match(selado, /const freeShipping = productFreeShippingLine\(freeShippingMinBRL\);/);
  const noSelado = selado.indexOf("<FreeShippingLine");
  assert.ok(noSelado > selado.indexOf("sem juros"), "depois das parcelas");
  assert.ok(noSelado > selado.indexOf("Kit com {kit.units} unidades"), "depois do kit");
  assert.ok(noSelado < selado.indexOf("<FreeShippingNote"), "antes da caixa Entrega");
  // No booster ela fica no lugar da faixa "Leve N": as duas nunca aparecem juntas.
  assert.match(selado, /\{offer\.kind === "none" && freeShipping && <FreeShippingLine text=\{freeShipping\} \/>\}/);
  // Esgotado não tem caixa de compra: a linha fica só no ramo à venda.
  assert.ok(noSelado > selado.indexOf("<SoldOutBox"));
  assert.ok(naCarta > carta.indexOf("<SoldOutBox"));

  // As páginas passam o mínimo do servidor para as duas telas.
  assert.match(le("app/carta/[slug]/page.tsx"), /<SingleDetailView\s+item=\{item\}\s+freeShippingMinBRL=\{freeShippingMinBRL\}/);
  assert.match(le("app/acessorio/[slug]/page.tsx"), /<SealedDetailView\s+item=\{item\}\s+freeShippingMinBRL=\{freeShippingMinBRL\}/);
  assert.match(le("app/selado/[slug]/page.tsx"), /freeShippingMinBRL=\{freeShippingMinBRL\}/);
});

test("sem a regra dos boosters no servidor (#229), o booster mostra a linha e não o Leve 3", () => {
  // boosterQty vem de freeShippingSKU/freeShippingQty; sem eles é 0 e a oferta é "none".
  assert.deepEqual(regra.pageBoosterOffer(0, null, 10, 1), { kind: "none" });
  assert.equal(regra.boosterDealFor(null, [{ sku: "x", name: "Booster" }]), null);
  // O booster de R$ 61,49 também mostra a linha: ela não depende do preço.
  assert.equal(regra.productFreeShippingLine(300), FRASE);
});
test("com regra, o hero troca o PLAYER 1 pelo selo, que leva a /frete e diz a frase inteira", () => {
  const html = renderToStaticMarkup(createElement(HomeHero, { freeShipping: FRASE }));
  assert.doesNotMatch(html, /PLAYER 1/);
  const selo = /<a[^>]*data-selo-frete[^>]*>(.*?)<\/a>/.exec(html);
  assert.ok(selo, "o selo está no hero");
  assert.match(selo[0], /href="\/frete"/);
  assert.equal(texto(selo[1]), `${FRASE} ›`);
  assert.doesNotMatch(texto(selo[1]), SEM_BOOSTER);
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
  // A página usa a mesma conta: sem mínimo, freeShippingBanner dá null.
  assert.equal(regra.freeShippingBanner(0), null);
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
    /const freeShipping = freeShippingBanner\(catalog\.freeShippingMinBRL\);/,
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
  for (const f of [
    "components/home/FreeShippingSeal.tsx",
    "components/home/HomeHero.tsx",
    "app/page.tsx",
    "components/product/FreeShippingLine.tsx",
  ]) {
    assert.doesNotMatch(le(f), /R\$\s?\d|4\.400|PAC_MAX|30 Anos/, f);
  }
  const fonte = le("lib/free-shipping.ts");
  for (const nome of ["export function freeShippingBanner", "export function productFreeShippingLine"]) {
    const inicio = fonte.indexOf(nome);
    assert.ok(inicio > 0, nome);
    const ajudante = fonte.slice(inicio, fonte.indexOf("\n}\n", inicio));
    assert.doesNotMatch(ajudante, /\d{2}|PAC_MAX|freeShippingRange|30 Anos/, nome);
  }
  for (const min of [300, 600, 4400]) {
    assert.doesNotMatch(regra.freeShippingBanner(min), / a R\$|até|4\.400$/);
  }
});
