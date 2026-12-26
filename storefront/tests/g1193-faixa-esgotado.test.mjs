import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1193: a carta esgotada com outra versão à venda ganha, no celular e no tablet, uma faixa
// logo abaixo da trilha que leva à mesma versão do botão da caixa ESGOTADO. O JSON-LD aponta
// essa versão no isSimilarTo; a oferta não muda. Desenho em design.md, "13ª volta · G1193".
// Catálogo inventado.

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
const { CartProvider } = await import("../lib/cart.tsx");
const { cardBanner, cardNext, otherVersion } = await import("../lib/sold-out-next.ts");
const { singleProductJsonLd } = await import("../lib/seo.ts");
const { relatedCards } = await import("../lib/related-cards.ts");
const { brl } = await import("../lib/format.ts");

const carta = (extra = {}) => ({
  kind: "single",
  slug: "chopper-teste-015-nm",
  sku: "TESTE-015",
  game: "onepiece",
  gameLabel: "One Piece",
  name: "Chopper Teste",
  set: "TST",
  number: "TST-015",
  condition: "NM",
  language: "",
  price: 100000,
  qty: 1,
  seller: { id: "collecta", name: "Collecta", rating: 5, sales: 1, ships: "24h" },
  offers: [],
  priceHistory: [],
  ...extra,
});

const ESGOTADA = carta({ soldOut: true, qty: 0 });
// Duas versões à venda: a faixa e o botão usam a mais barata.
const RP_CARA = carta({ slug: "chopper-teste-015-rp-mp", number: "TST-015-RP", condition: "MP", price: 130000 });
const RP = carta({ slug: "chopper-teste-015-rp-nm", number: "TST-015-RP", condition: "NM", price: 115000 });
const VERSOES = [RP_CARA, RP];

const limpa = (html) => html.replace(/<!-- -->/g, "");
const tela = (item, soldOutBanner) =>
  limpa(
    renderToStaticMarkup(
      createElement(CartProvider, null, createElement(SingleDetailView, { item, soldOutBanner, setHref: "/singles/onepiece" })),
    ),
  );
const FAIXA = /<a ([^>]*)><span><strong>Esta esgotou\.<\/strong> ([^<]*)<\/span><span[^>]*>VER ›<\/span><\/a>/;
const attr = (attrs, name) => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1];

test("G1193: a faixa usa a mesma versão e o mesmo destino do botão da caixa", () => {
  const versao = otherVersion(VERSOES);
  assert.equal(versao, RP);
  const faixa = cardBanner(versao);
  assert.deepEqual(faixa, { version: "TST-015-RP · NM", price: brl(115000), href: "/carta/chopper-teste-015-rp-nm" });
  assert.equal(faixa.href, cardNext(versao, "grade", "/singles/onepiece").href);
  // Sem outra versão à venda, não há faixa.
  assert.equal(cardBanner(undefined), undefined);
  assert.equal(cardBanner(otherVersion([{ ...RP, soldOut: true, qty: 0 }])), undefined);
});

test("G1193: esgotada com versão à venda mostra a faixa logo abaixo da trilha, só abaixo de 1024", () => {
  const html = tela(ESGOTADA, cardBanner(otherVersion(VERSOES)));
  const m = FAIXA.exec(html);
  assert.ok(m, "faixa não apareceu");
  assert.equal(attr(m[1], "href"), "/carta/chopper-teste-015-rp-nm");
  assert.equal(m[2], `A TST-015-RP · NM está à venda por ${brl(115000)} no Pix.`);
  const cls = attr(m[1], "class").split(" ");
  for (const c of ["lg:hidden", "min-h-[48px]", "flex", "border-brand-soft", "sticker"]) {
    assert.ok(cls.includes(c), c);
  }
  // Entre a trilha e a grade da foto, antes do h1.
  const trilha = html.indexOf('<nav aria-label="Trilha"');
  const faixa = html.indexOf(m[0]);
  assert.ok(trilha >= 0 && trilha < faixa, "faixa antes da trilha");
  assert.ok(faixa < html.indexOf("<h1"), "faixa depois do título");
  assert.ok(faixa < html.indexOf('class="mt-6 grid'), "faixa depois da grade");
  // A caixa ESGOTADO de baixo fica: o WhatsApp continua lá.
  assert.match(html, /PERGUNTAR NO WHATSAPP/);
});

test("G1193: sem versão à venda, e na carta à venda, a tela fica como hoje", () => {
  assert.doesNotMatch(tela(ESGOTADA, undefined), /Esta esgotou\./);
  // A carta à venda nunca mostra a faixa, mesmo se ela chegar.
  assert.doesNotMatch(tela(RP, cardBanner(RP_CARA)), /Esta esgotou\./);
  assert.equal(tela(RP, undefined), tela(RP, cardBanner(RP_CARA)));
});

test("G1193: a página calcula a faixa só na esgotada, com a versão do botão", () => {
  const pagina = le("app/carta/[slug]/page.tsx");
  assert.match(pagina, /const forSale = item\.soldOut \? otherVersion\(versions\) : undefined;/);
  assert.match(pagina, /const soldOutBanner = cardBanner\(forSale\);/);
  assert.match(pagina, /soldOutBanner=\{soldOutBanner\}/);
  assert.match(pagina, /singleProductJsonLd\(item, freeShippingMinBRL, reviews, forSale\)/);
  // relatedCards traz as versões que a página usa: a faixa vê a RP à venda.
  const { versions } = relatedCards(ESGOTADA, [RP, RP_CARA]);
  assert.equal(cardBanner(otherVersion(versions)).href, "/carta/chopper-teste-015-rp-nm");
});

test("G1193: isSimilarTo aponta a versão à venda; a oferta não muda", () => {
  const sem = singleProductJsonLd(ESGOTADA, 300);
  const com = singleProductJsonLd(ESGOTADA, 300, null, RP);
  assert.equal("isSimilarTo" in sem, false);
  assert.equal(com.isSimilarTo["@type"], "Product");
  assert.match(com.isSimilarTo.url, /\/carta\/chopper-teste-015-rp-nm$/);
  assert.equal(typeof com.isSimilarTo.name, "string");
  assert.ok(com.isSimilarTo.name.length > 0);
  const { isSimilarTo, ...resto } = com;
  assert.deepEqual(resto, sem);
  // Na carta à venda, nada entra.
  assert.equal("isSimilarTo" in singleProductJsonLd(RP, 300, null, RP_CARA), false);
});
