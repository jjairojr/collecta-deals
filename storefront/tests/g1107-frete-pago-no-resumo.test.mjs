import "./hooks.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

// G1107 (Designer, design.md "#578 complemento · caixa do Resumo com frete pago escolhido"):
// na caixa do Resumo do checkout, com o frete grátis liberado e um frete pago escolhido, a
// frase deixa de dizer "liberado ✓" e diz que o frete escolhido é pago. A barra cheia fica,
// com a mesma letra e cor. Frete grátis escolhido, frete não escolhido, carrinho, aviso de
// adicionado, caixa do topo do celular e barra fixa ficam como antes. Só dado inventado.

const NEW = "Frete grátis na opção mais barata. Você escolheu um frete pago.";
const OLD = "Frete grátis liberado na opção mais barata ✓";

const data = (src) => `data:text/javascript,${encodeURIComponent(src)}`;
registerHooks({
  resolve(spec, ctx, next) {
    if (ctx.parentURL?.endsWith("/components/cart/FreeShippingNudge.tsx")) {
      if (spec === "next/navigation") return { url: data("export const usePathname = () => '/checkout';"), shortCircuit: true };
      if (spec === "@/lib/cart") return { url: data("export const useCart = () => ({ total: 0 });"), shortCircuit: true };
      if (spec === "@/lib/analytics") {
        return { url: data("export const trackFreeShippingBarView = () => {}; export const trackFreeShippingUnlocked = () => {};"), shortCircuit: true };
      }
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

const { FreeShippingNudgeBar } = await import("../components/cart/FreeShippingNudge.tsx");
const { nudgeBar } = await import("../lib/free-shipping-nudge.ts");
const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement } = await import("react");
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const view = read("components/checkout/CheckoutView.tsx");

// A tag da caixa do Resumo, do jeito que está no checkout.
const resumo = view.indexOf('<div className="font-pixel text-[11px] text-brand-soft">RESUMO</div>');
const tagStart = view.indexOf("<FreeShippingNudgeBar bar={freeBar}", resumo);
const tag = view.slice(tagStart, view.indexOf("/>", tagStart) + 2);
function prop(src, name) {
  const at = src.indexOf(`${name}={`);
  if (at < 0) return undefined;
  let depth = 0;
  for (let i = at + name.length + 1; i < src.length; i++) {
    if (src[i] === "{") depth++;
    if (src[i] === "}" && --depth === 0) return src.slice(at + name.length + 2, i);
  }
  throw new Error(name);
}
const paidExpr = prop(tag, "paid");
const shipExpr = view.match(/const shippingCents = ([^;]+);/)[1];
const cents = (brl) => Math.round(brl * 100);
// O que o checkout passa à caixa do Resumo, com as contas do próprio checkout.
function resumoPaid(chosen) {
  const shippingCents = new Function("chosen", "cents", `return (${shipExpr});`)(chosen, cents);
  if (paidExpr === undefined) return false;
  return new Function("chosen", "shippingCents", `return (${paidExpr});`)(chosen, shippingCents);
}
const className = prop(tag, "className") ?? tag.match(/className="([^"]+)"/)[1];
function resumoBox(bar, chosen) {
  return renderToStaticMarkup(createElement(FreeShippingNudgeBar, { bar, pix: true, track: "bg-outline", className, paid: resumoPaid(chosen) }));
}
const phrase = (html) => {
  const m = html.match(/<p class="([^"]*)">([\s\S]*?)<\/p>/);
  return { cls: m[1], text: m[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim() };
};
const fill = (html) => html.match(/aria-valuenow="(\d+)"/)[1];

// Mínimo inventado de R$ 300,00; carrinho de R$ 700,00 no Pix (liberado) e de R$ 200,00 (falta).
const MIN = 300;
const free = nudgeBar(MIN, 70000, false);
const missing = nudgeBar(MIN, 20000, false);
const PAC = { serviceID: 1, name: "Entrega A", priceBRL: 35.48 };
const FREE = { serviceID: 2, name: "Entrega B", priceBRL: 0 };

test("G1107 frete pago escolhido com o grátis liberado: a frase nova, sem ✓, e a barra cheia", () => {
  assert.equal(free.kind, "free");
  const html = resumoBox(free, PAC);
  const p = phrase(html);
  assert.equal(p.text, NEW);
  assert.doesNotMatch(html, /✓|liberado/);
  assert.equal(p.cls, "text-[13px] leading-snug text-white", "mesma letra e cor");
  assert.equal(fill(html), "100", "a barra cheia fica");
  assert.doesNotMatch(html, /<a\b|href=/, "sem link novo");
  assert.doesNotMatch(html, /Entrega A|Correios|PAC|SEDEX|Jadlog/, "sem transportadora");
});

test("G1107 frete grátis escolhido e frete não escolhido: a frase de antes, com ✓", () => {
  for (const chosen of [FREE, null]) {
    const html = resumoBox(free, chosen);
    assert.equal(phrase(html).text, OLD, JSON.stringify(chosen));
    assert.equal(fill(html), "100");
  }
});

test("G1107 sem o grátis liberado, com frete pago escolhido: o \"Faltam\" de antes", () => {
  const html = resumoBox(missing, PAC);
  assert.equal(phrase(html).text, "Faltam R$ 100,00 no Pix para o frete grátis.");
  assert.equal(fill(html), String(missing.pct));
});

test("G1107 a barra sem o sinal novo fica igual (aviso de adicionado e caixa do topo)", () => {
  const base = { bar: free, pix: true, track: "bg-outline", className: "x" };
  assert.equal(phrase(renderToStaticMarkup(createElement(FreeShippingNudgeBar, base))).text, OLD);
  assert.equal(phrase(renderToStaticMarkup(createElement(FreeShippingNudgeBar, { bar: free }))).text, OLD);
});

test("G1107 só a caixa do Resumo passa o frete pago; o resto do checkout não muda", () => {
  assert.equal(view.match(/\bpaid=\{/g)?.length, 1, "um só lugar");
  assert.ok(tagStart > resumo && view.indexOf("{itemRows}", resumo) > tagStart, "a caixa do Resumo");
  // Caixa do topo do celular, aviso de adicionado e carrinho sem o sinal.
  const top = view.match(/topBox && step !== STEP_REVIEW && \(\s*<FreeShippingNudgeBar[\s\S]*?\/>/)[0];
  assert.doesNotMatch(top, /paid/);
  for (const f of ["components/cart/CartToast.tsx", "components/cart/CartView.tsx"]) {
    assert.doesNotMatch(read(f), /\bpaid=\{/, f);
  }
  // Retirada, juntar pedido e cofre seguem sem a barra; a barra fixa segue olhando o grátis.
  assert.match(view, /const freeBar =\s+mode === "ship"/);
  assert.match(view, /mode === "ship" && !!chosen && shippingCents === 0\);/);
});
