import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G244 (design.md, "G244 (24/12)" e a revisão com o E458): no computador, a barra fixa do
// carrinho aparece só quando o FINALIZAR COMPRA do Resumo não está inteiro na tela. G1088: o
// TOTAL do Resumo do carrinho com o "R$" junto do número, e a letra menor no computador com 4 ou
// mais dígitos. G1089: a mesma regra no TOTAL do checkout. Carrinho inventado, tela desenhada.
const de = (globalThis.g244 = { lines: [] });
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") {
      return faz(`import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
        export default ({ href, children, prefetch, ...p }) => createElement("a", { href, ...p }, children);`);
    }
    if (spec === "next/image") {
      return faz("export default () => null");
    }
    if (spec === "next/navigation") {
      return faz(`export const useSearchParams = () => new URLSearchParams("");
        export const useRouter = () => ({ replace() {}, push() {} }); export const usePathname = () => "/";`);
    }
    if (spec === "@/lib/cart") {
      return faz(`const n = () => {}; export const useCart = () => { const { lines } = globalThis.g244;
        return { lines, soldOut: [], count: lines.length, total: lines.reduce((s, l) => s + l.price * l.qty, 0), lastAdded: null,
          add: n, ensure: n, setQty: n, remove: n, clear: n, settle: n, reprice: n, cap: n }; };`);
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

const React = await import("react");
const h = React.createElement;
const { renderToStaticMarkup } = await import("react-dom/server");
const { brl, brlTogether, totalLgSize } = await import("../lib/format.ts");
const { default: CartView } = await import("../components/cart/CartView.tsx");
const { AccountProvider } = await import("../lib/account.tsx");

const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const cart = le("components/cart/CartView.tsx");
const checkout = le("components/checkout/CheckoutView.tsx");
const css = le("app/globals.css");
const texto = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const classes = (c) => c.split(/\s+/).filter(Boolean);

/** Roda uma expressão do arquivo como ela está, com os nomes que ela usa. */
function avalia(fonte, escopo) {
  const { outputText } = ts.transpileModule(`return (${fonte});`, {
    compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 },
  });
  const nomes = Object.keys(escopo);
  return new Function("React", ...nomes, outputText)(React, ...nomes.map((n) => escopo[n]));
}

/** O bloco inteiro de um elemento, da abertura ao fechamento que casa com ela. */
function bloco(html, abre) {
  const ini = html.indexOf(abre);
  assert.ok(ini >= 0, abre);
  const tag = abre.match(/^<(\w+)/)[1];
  const re = new RegExp(`<${tag}[\\s>]|</${tag}>`, "g");
  re.lastIndex = ini;
  let nivel = 0;
  for (let m; (m = re.exec(html)); ) {
    nivel += m[0].startsWith("</") ? -1 : 1;
    if (nivel === 0) {
      return html.slice(ini, re.lastIndex);
    }
  }
  assert.fail(`${abre} sem fechamento`);
}

const item = (price, cardPrice = price) => ({
  slug: "booster-inventado", sku: "sealed|pokemon|booster inventado|||", kind: "sealed", name: "Booster inventado",
  meta: "Pokémon", seller: "collecta", price, cardPrice, qty: 1, stock: 20,
});
function carrinho(price, cardPrice) {
  de.lines = [item(price, cardPrice)];
  return renderToStaticMarkup(h(AccountProvider, null, h(CartView, { freeShippingMinBRL: 300, boosterDeal: null })));
}
const barra = (html) => bloco(html, '<div class="barra-fixa ');

// As classes da main (8a996773) que ficam iguais abaixo de lg.
const BARRA_MAIN = "barra-fixa fixed inset-x-0 bottom-0 z-40 border-t-4 border-brand bg-outline px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3";
const LINHA_MAIN = "barra-fixa-alta mb-2 text-[12px] font-bold leading-[18px] text-white";
const PAGAR_MAIN = "mt-5 hidden w-full rounded-[10px] border-4 border-white bg-brand px-6 py-3.5 text-center font-pixel text-[11px] text-white transition-transform hover:-translate-y-0.5 lg:block";
const TOTAL_MAIN = "font-pixel text-[18px] text-brand sm:text-[22px]";

test("G244.1 a barra tem lg:hidden só com o FINALIZAR COMPRA do Resumo na tela; abaixo de lg, as classes da main", () => {
  const m = cart.match(/className=\{(`barra-fixa [^`]*`)\}/);
  assert.ok(m, "a classe da barra");
  const na = (payInView) => classes(avalia(m[1], { payInView }));
  assert.ok(na(true).includes("lg:hidden"), "botão do Resumo inteiro: sem barra no computador");
  assert.ok(!na(false).includes("lg:hidden"), "botão do Resumo fora da tela: barra no computador");
  for (const v of [true, false]) {
    assert.deepEqual(na(v).filter((c) => !c.startsWith("lg:")), [...classes(BARRA_MAIN), "barra-fixa-lg"]);
  }
  assert.deepEqual(na(false).filter((c) => c.startsWith("lg:")), ["lg:px-7"]);
  // Na 1ª pintura, sem medir ainda, a barra fica fora no computador (não pisca).
  assert.ok(classes(barra(carrinho(1000)).match(/^<div class="([^"]*)"/)[1]).includes("lg:hidden"));
});

test("G244.2 no computador a linha do frete sai da barra, e o conteúdo fica sob o Resumo", () => {
  const b = barra(carrinho(1000, 1100));
  const linha = b.match(/<p data-linha-frete-barra="true" class="([^"]*)"/);
  assert.ok(linha, "a linha do frete");
  assert.deepEqual(classes(linha[1]), [...classes(LINHA_MAIN), "lg:hidden"]);
  assert.match(b, /<div class="flex items-center gap-3 lg:mx-auto lg:max-w-\[1044px\]">/);
  // Nenhum texto novo na barra.
  assert.equal(texto(b), "Faltam R$ 290,00 para o frete grátis Total sem o frete R$ 10,00 no Pix · R$ 11,00 no cartão FINALIZAR");
});

test("G244.3 o observador mede o FINALIZAR COMPRA do Resumo inteiro; o botão fica igual", () => {
  const link = cart.match(/<Link\s+href="\/checkout"\s+onClick=\{startCheckout\}\s+ref=\{setPayLink\}\s+className="([^"]*)"/);
  assert.ok(link, "o ref está no FINALIZAR COMPRA do Resumo");
  assert.equal(link[1], PAGAR_MAIN);
  assert.equal(cart.match(/ref=\{setPayLink\}/g).length, 1, "só o do Resumo; o da barra não");
  assert.match(cart, /const \[payInView, setPayInView\] = useState\(true\);/);
  assert.match(
    cart,
    /new IntersectionObserver\(\(\[e\]\) => setPayInView\(e\.intersectionRatio >= 0\.99\), \{ threshold: \[0, 0\.99\] \}\);/,
  );
  assert.match(cart, /io\.observe\(payLink\);\s*return \(\) => io\.disconnect\(\);\s*\}, \[payLink\]\);/);
});

test("G244.4 no computador a página guarda sempre o lugar da barra; abaixo de lg, igual", () => {
  assert.match(css, /@media \(min-width: 1024px\) \{\s*body:has\(\.barra-fixa-lg\) \{\s*padding-bottom: 92px;\s*\}\s*\}/);
  assert.match(
    css,
    /@media \(max-width: 1023\.98px\) \{\s*body:has\(\.barra-fixa\) \{\s*--barra-fixa: calc\(92px \+ var\(--barra-fixa-linha, 0px\) \+ max\(12px, env\(safe-area-inset-bottom\)\)\);\s*padding-bottom: var\(--barra-fixa\);\s*\}/,
  );
  assert.equal(css.match(/barra-fixa-lg/g).length, 1);
  // O selado tem barra-fixa, mas não a barra-fixa-lg: no computador ele fica como está.
  assert.doesNotMatch(le("components/product/SealedDetailView.tsx"), /barra-fixa-lg/);
});

test("totalLgSize: até 9 caracteres nada; 11 e 12, 18 px; 13 ou mais, 16 px", () => {
  const casos = [
    [34290, 9, ""],
    [99999, 9, ""],
    [100000, 11, "lg:text-[18px]"],
    [962692, 11, "lg:text-[18px]"],
    [1025752, 12, "lg:text-[18px]"],
    [9999999, 12, "lg:text-[18px]"],
    [10000000, 13, "lg:text-[16px]"],
  ];
  for (const [cents, len, cls] of casos) {
    const t = brlTogether(cents);
    assert.equal(t.length, len, t);
    assert.equal(totalLgSize(t), cls, t);
  }
});

test("G1088 o TOTAL do Resumo: R$ junto do número e a letra pelo tamanho só no computador", () => {
  for (const [cents, lg] of [
    [34290, []],
    [962692, ["lg:text-[18px]"]],
    [1025752, ["lg:text-[18px]"]],
    [10000000, ["lg:text-[16px]"]],
  ]) {
    const html = carrinho(cents);
    const total = html.match(/<span class="font-pixel text-\[10px\] text-white">TOTAL<\/span><span class="([^"]*)">([^<]*)<\/span>/);
    assert.ok(total, `${cents}`);
    assert.deepEqual(classes(total[1]), [...classes(TOTAL_MAIN), ...lg], `${cents}`);
    assert.equal(total[2], brlTogether(cents));
    assert.ok(total[2].startsWith("R$\u00a0"), "espaço que não quebra depois do R$");
    // O Subtotal e a barra continuam com brl().
    assert.match(html, new RegExp(`<dd class="text-white">${brl(cents).replace(/[.$]/g, "\\$&")}</dd>`), "Subtotal");
    assert.ok(barra(html).includes(`>${brl(cents)}</div>`), "barra");
  }
});

test("G1089 o TOTAL do checkout segue a mesma regra; a barra do celular fica com brl()", () => {
  assert.match(checkout, /const totalText = brlTogether\(shownTotalCents\);/);
  const span = checkout.match(/<span className=\{`font-pixel text-\[18px\] text-brand sm:text-\[22px\] \$\{totalLgSize\(totalText\)\}`\}>\{totalText\}<\/span>/);
  assert.ok(span, "o TOTAL do resumo do checkout");
  for (const [cents, lg] of [
    [64294, []],
    [962692, ["lg:text-[18px]"]],
    [1025752, ["lg:text-[18px]"]],
    [10000000, ["lg:text-[16px]"]],
  ]) {
    const totalText = brlTogether(cents);
    const html = renderToStaticMarkup(avalia(span[0], { totalText, totalLgSize }));
    const m = html.match(/^<span class="([^"]*)">([^<]*)<\/span>$/);
    assert.deepEqual(classes(m[1]), [...classes(TOTAL_MAIN), ...lg], `${cents}`);
    assert.equal(m[2], brlTogether(cents));
    assert.ok(m[2].startsWith("R$\u00a0"));
  }
  assert.equal((checkout.match(/\{brl\(shownTotalCents\)\}/g) ?? []).length, 1, "só a barra fixa do celular");
  assert.equal((checkout.match(/\{brl\(totalCents\)\}/g) ?? []).length, 0);
  assert.equal(cart.match(/totalLgSize\(/g).length, 1);
});
