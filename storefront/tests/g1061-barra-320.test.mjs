import "./hooks.mjs";
import { a100 } from "./letra-grande.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1061 (design.md, "Barra fixa do carrinho a 320 com total alto"): com total de R$ 10.000 ou mais,
// o total da barra fica em 12px abaixo de 360 e 13px a partir de 360. A linha do cartão só quebra
// depois de "no Pix ·": "R$ X no cartão" fica inteiro. Texto, preço e botão não mudam.
// A barra é desenhada de verdade, com itens inventados.
const de = (globalThis.g1061 = { lines: [] });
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
      return faz(`const n = () => {}; export const useCart = () => { const { lines } = globalThis.g1061;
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
const { default: CartView } = await import("../components/cart/CartView.tsx");
const { AccountProvider } = await import("../lib/account.tsx");
const { brl } = await import("../lib/format.ts");

const texto = (html) => html.replace(/<[^>]+>/g, "").replace(/[ \t\r\n]+/g, " ").trim();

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

/** A barra fixa com um item inventado: preço no Pix e no cartão, em centavos. */
function barra(price, cardPrice = price) {
  de.lines = [{ slug: "booster-inventado", sku: "sealed|pokemon|booster inventado|||", kind: "sealed", name: "Booster inventado", meta: "Pokémon", seller: "collecta", price, cardPrice, qty: 1, stock: 20 }];
  const html = renderToStaticMarkup(h(AccountProvider, null, h(CartView, { freeShippingMinBRL: 300, boosterDeal: null })));
  // G1288: a barra a 100%, sem as classes de letra grande.
  return a100(bloco(html, '<div class="barra-fixa '));
}
const total = (b) => b.match(/<div class="(mt-1 whitespace-nowrap font-pixel [^"]*)">([^<]*)<\/div>/);
const linha = (b) => bloco(b.slice(b.indexOf('<div class="text-[11px] text-muted">')), '<div class="text-[11px] text-muted">');

const CASOS = [
  { pix: 999_999, cartao: 1_099_999, grande: false },
  { pix: 1_000_000, cartao: 1_100_000, grande: true },
  { pix: 9_999_999, cartao: 10_999_999, grande: true },
  { pix: 1_000_000, cartao: 1_000_000, grande: true },
  { pix: 1_000, cartao: 1_100, grande: false },
];

test("G1061.1 total de R$ 10.000 ou mais: 12px abaixo de 360 e 13px a partir de 360; abaixo disso, igual a hoje", () => {
  for (const c of CASOS) {
    const t = total(barra(c.pix, c.cartao));
    assert.ok(t, `${c.pix}: o total da barra existe`);
    assert.equal(t[2], brl(c.pix), `${c.pix}: o mesmo valor de hoje`);
    const classe = c.grande ? "text-[12px] min-[360px]:text-[13px]" : "text-[13px]";
    assert.equal(t[1], `mt-1 whitespace-nowrap font-pixel ${classe} text-brand`, `${c.pix}`);
  }
});

test("G1061.2 a linha do cartão só quebra depois de \"no Pix ·\": o valor no cartão fica inteiro", () => {
  for (const c of CASOS.filter((c) => c.cartao !== c.pix)) {
    assert.equal(
      linha(barra(c.pix, c.cartao)),
      `<div class="text-[11px] text-muted">no Pix · <span class="whitespace-nowrap">${brl(c.cartao)} no cartão</span></div>`,
      `${c.pix}`,
    );
  }
  assert.equal(linha(barra(1_000_000)), '<div class="text-[11px] text-muted">no Pix</div>', "sem diferença, fica \"no Pix\"");
});

test("G1061.3 texto, preço e botão iguais: só muda a letra do total e onde a linha quebra", () => {
  for (const c of CASOS) {
    const b = barra(c.pix, c.cartao);
    const esperado = c.cartao !== c.pix ? `no Pix · ${brl(c.cartao)} no cartão` : "no Pix";
    assert.equal(texto(linha(b)), esperado, `${c.pix}`);
    // A linha do frete grátis, acima, não muda com o G1061; aqui fica o resto da barra.
    const resto = b.slice(b.indexOf('<div class="flex items-center gap-3">'));
    assert.equal(texto(resto), `Total sem o frete${brl(c.pix)}${esperado}FINALIZAR`, `${c.pix}`);
    assert.equal(resto.split("R$").length - 1, c.cartao !== c.pix ? 2 : 1, `${c.pix}: nenhum valor novo`);
    assert.match(b, /<a href="\/checkout" class="flex min-h-\[48px\] shrink-0 items-center rounded-\[10px\] bg-brand px-4 font-pixel text-\[10px\] text-white">/);
  }
});
