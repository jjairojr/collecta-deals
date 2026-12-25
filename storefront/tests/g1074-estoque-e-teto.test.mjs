import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1074: a carta mostra o estoque sempre que há, e no teto o + explica por que parou.
// Texto e posições do desenho (design.md, "## G1074"). Catálogo inventado.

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
      return {
        url: "data:text/javascript,export default function Image(p){return globalThis.__g1074Img(p)}",
        shortCircuit: true,
      };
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
globalThis.__g1074Img = (p) => createElement("img", { alt: p.alt, src: String(p.src) });
const { default: Stepper } = await import("../components/ui/Stepper.tsx");
const { default: SingleDetailView } = await import("../components/product/SingleDetailView.tsx");
const { CartProvider } = await import("../lib/cart.tsx");
const { capNote, cartCapNote, stockLabel, LOW_STOCK } = await import("../lib/stock.ts");
const { lineCap, MAX_LINE_QTY } = await import("../lib/cart-add.ts");

const limpa = (html) => html.replace(/<!-- -->/g, "");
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
  qty: 4,
  seller: { id: "collecta", name: "Collecta", rating: 5, sales: 1, ships: "24h" },
  offers: [],
  priceHistory: [],
  ...extra,
});
const pagina = (extra) =>
  limpa(renderToStaticMarkup(createElement(CartProvider, null, createElement(SingleDetailView, { item: carta(extra) }))));
const passo = (props) => limpa(renderToStaticMarkup(createElement(Stepper, { onChange() {}, ...props })));
const mais = (html) => html.match(/<button[^>]*aria-label="Aumentar quantidade"[^>]*>/)[0];
const status = (html) => html.match(/<span[^>]*role="status"[^>]*>([^<]*)<\/span>/);

test("G1074.1: a carta com 4 mostra 4 UN, com 3 RESTAM 3, e esgotada não mostra selo", () => {
  assert.match(pagina({ qty: 4 }), /text-brand">4 UN<\/span>/);
  assert.match(pagina({ qty: 12 }), /text-brand">12 UN<\/span>/);
  assert.match(pagina({ qty: 3 }), /text-brand">RESTAM 3<\/span>/);
  const esgotada = pagina({ qty: 4, soldOut: true });
  assert.doesNotMatch(esgotada, /4 UN|RESTAM/);
  // O número que separa os dois textos não muda.
  assert.equal(LOW_STOCK, 3);
  assert.equal(stockLabel(3), "RESTAM 3");
  assert.equal(stockLabel(4), "4 UN");
});

test("G1074.1b: a linha do teto na carta, no lugar e com a classe do desenho", () => {
  // Começa em 1: com 1 só no estoque a linha já aparece; com 4 ainda não.
  const uma = pagina({ qty: 1 });
  assert.match(uma, /<p aria-hidden="true" class="order-2 -mt-1 basis-full text-\[13px\] leading-5 text-muted sm:order-3">Temos <strong class="text-white">1<\/strong> no estoque\.<\/p>/);
  assert.match(uma, /role="status" class="sr-only">Temos 1 no estoque\.<\/span>/);
  assert.doesNotMatch(pagina({ qty: 4 }), /no estoque\.<\/p>/);
  // Logo depois do coração, antes do COMPRAR AGORA.
  const src = le("components/product/SingleDetailView.tsx");
  const coracao = src.indexOf('aria-label="Adicionar à lista de desejos"');
  const linha = src.indexOf("{qty >= item.qty && (");
  const comprar = src.indexOf('aria-label="Comprar agora e ir para o checkout"');
  assert.ok(coracao > 0 && linha > coracao && comprar > linha);
  assert.match(src, /<Stepper value=\{qty\} onChange=\{setQty\} max=\{item\.qty\} capNote=\{capNote\(item\.qty\)\} \/>/);
});

test("G1074.2: no teto o + tem aria-disabled, não disabled, e o status diz o estoque", () => {
  const teto = passo({ value: 4, max: 4, capNote: capNote(4) });
  assert.match(mais(teto), /aria-disabled="true"/);
  assert.doesNotMatch(mais(teto), /\sdisabled=""/);
  // No teto, o + clareia com cor misturada, sem opacidade (G1074, anel).
  assert.match(mais(teto), /aria-disabled:bg-\[color:color-mix\(in_srgb,var\(--color-brand-soft\)_40%,white\)\]/);
  assert.equal(status(teto)[1], "Temos 4 no estoque.");
  const id = status(teto)[0].match(/id="([^"]+)"/)[1];
  assert.match(mais(teto), new RegExp(`aria-describedby="${id}"`));

  const abaixo = passo({ value: 3, max: 4, capNote: capNote(4) });
  assert.doesNotMatch(mais(abaixo), /aria-disabled="|aria-describedby=/);
  assert.equal(status(abaixo)[1], "");

  // O selado não recebe capNote: só o aria-disabled, sem status.
  const selado = passo({ value: 4, max: 4, touch: true });
  assert.match(mais(selado), /aria-disabled="true"/);
  assert.equal(status(selado), null);
  assert.match(le("components/product/SealedDetailView.tsx"), /<Stepper value=\{qty\} onChange=\{setQty\} max=\{lineCap\(maxQty\)\} touch \/>/);

  // O − continua com disabled no mínimo.
  assert.match(passo({ value: 1, max: 4 }), /aria-label="Diminuir quantidade" disabled=""/);
});

test("G1074.2b: o + no teto não chama onChange; abaixo dele sobe 1", () => {
  const calls = [];
  const clique = (value, max) => {
    // O Stepper usa useId: chamado dentro de um render para ter os hooks.
    let el;
    renderToStaticMarkup(createElement(() => ((el = Stepper({ value, max, onChange: (n) => calls.push(n) })), null)));
    const botoes = el.props.children.filter((c) => c && c.type === "button");
    botoes[1].props.onClick();
  };
  clique(4, 4);
  assert.deepEqual(calls, []);
  clique(3, 4);
  assert.deepEqual(calls, [4]);
});

test("G1074.3: no carrinho, Temos 4 no estoque. no teto do estoque e Até 99 por item. no limite", () => {
  assert.equal(cartCapNote(4), "Temos 4 no estoque.");
  assert.equal(cartCapNote(1), "Temos 1 no estoque.");
  assert.equal(cartCapNote(150), "Até 99 por item.");
  assert.equal(cartCapNote(undefined), "Até 99 por item.");
  assert.equal(lineCap(150), MAX_LINE_QTY);
  assert.equal(MAX_LINE_QTY, 99);
  const src = le("components/cart/CartView.tsx");
  assert.match(src, /capNote=\{cartCapNote\(l\.stock\)\}/);
  assert.match(
    src,
    /\{l\.qty >= lineCap\(l\.stock\) && \(\s*<p aria-hidden="true" className="order-last basis-full text-xs leading-4 text-muted sm:order-none sm:basis-auto sm:whitespace-nowrap sm:text-right">\s*\{cartCapNote\(l\.stock\)\}\s*<\/p>/,
  );
  // Logo depois do Stepper do carrinho, antes do Tirar.
  const stepper = src.indexOf("capNote={cartCapNote(l.stock)}");
  const linha = src.indexOf("{l.qty >= lineCap(l.stock) && (");
  const tirar = src.indexOf("onClick={() => take(l)}");
  assert.ok(stepper > 0 && linha > stepper && tirar > linha);
});

test("G1074.5: o anel de foco do − e do + não é cortado nem apagado, também no teto", () => {
  const caixa = (html) => html.match(/<div class="sticker[^"]*"/)[0];
  const menos = (html) => html.match(/<button[^>]*aria-label="Diminuir quantidade"[^>]*>/)[0];
  for (const props of [{ value: 2, max: 4 }, { value: 4, max: 4, capNote: capNote(4) }, { value: 1, max: 4, onRemove() {} }]) {
    const h = passo(props);
    // A caixa não corta o que sai dos botões.
    assert.doesNotMatch(caixa(h), /overflow-(hidden|clip)/);
    assert.match(caixa(h), /rounded-\[10px\]/);
    // Os cantos de fora dos botões seguem a borda da caixa.
    assert.match(menos(passo({ value: 2, max: 4 })), /rounded-l-\[6px\]/);
    assert.match(mais(h), /rounded-r-\[6px\]/);
    // O + não usa opacidade: ela apagaria o anel junto.
    assert.doesNotMatch(mais(h), /opacity/);
  }
  const teto = mais(passo({ value: 4, max: 4, capNote: capNote(4) }));
  assert.match(teto, /aria-disabled:text-\[color:color-mix\(in_srgb,var\(--color-outline\)_40%,white\)\]/);
  assert.match(teto, /aria-disabled:border-\[color:color-mix\(in_srgb,var\(--color-outline\)_40%,white\)\]/);
  // O anel continua o mesmo, e só no foco de teclado.
  const arcade = le("../shared/arcade.css");
  assert.match(arcade, /:where\(a, button, input, select, \[tabindex\]\):focus-visible \{\s*outline: 3px solid var\(--color-brand-soft\);\s*outline-offset: 2px;/);
  assert.doesNotMatch(le("components/ui/Stepper.tsx"), /focus:|outline-/);
});

test("G1074.4: nenhuma frase tem urgência nem promessa de aviso", () => {
  const frases = [capNote(1), capNote(4), cartCapNote(4), cartCapNote(150), stockLabel(1), stockLabel(4)];
  for (const f of frases) {
    assert.doesNotMatch(f, /só|últim|corra|acaba|avis/i, f);
  }
  assert.doesNotMatch(pagina({ qty: 1 }), /só \d|últim|corra|acabando|avisamos|te avis/i);
});
