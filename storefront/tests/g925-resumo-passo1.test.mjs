import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G925: no celular, o passo 1 do checkout mostra "N itens · R$ X no Pix" e abre a lista. Vindo do
// COMPRAR AGORA com outros itens no carrinho, abre já aberto com o aviso, uma vez só.
const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const tela = ler("components/checkout/CheckoutView.tsx");
const carta = ler("components/product/SingleDetailView.tsx");
const selado = ler("components/product/SealedDetailView.tsx");
const resumo = tela.slice(tela.indexOf("{/* G925:"), tela.indexOf("<BarViewEvent"));
const { BUY_NOW_OTHERS_KEY, markBuyNowWithOthers, takeBuyNowWithOthers } = await import("../lib/buy-now-others.ts");

const AVISO = "O carrinho já tinha outros itens. Eles vão junto neste pedido. Para tirar, toque em Editar carrinho.";

function sessao() {
  const m = new Map();
  globalThis.sessionStorage = {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
  return m;
}

test("fica entre os passos e o cartão da entrega, só no passo 1 e só no celular", () => {
  assert.ok(resumo.length > 0, "o resumo existe");
  assert.ok(tela.indexOf("{/* G925:") > tela.indexOf("<StepIndicator current={step}"), "depois dos passos");
  assert.ok(tela.indexOf("{/* G925:") < tela.indexOf("<StepCard step={STEP_DELIVERY}"), "antes do Para onde vai?");
  assert.match(resumo, /\{step === STEP_DELIVERY && lines\.length > 0 && \(\s*<div data-resumo-passo1 className="lg:hidden">/);
});

test("a linha fechada: N itens · R$ X no Pix, com o mesmo pixCents e a contagem da barra", () => {
  assert.match(resumo, /<span className="font-semibold">\{unitsLabel\(units\)\}<\/span> ·/);
  assert.match(resumo, /<span className="font-semibold">\{brl\(pixCents\)\}<\/span> no Pix/);
  // Nenhum cálculo novo: o valor é o pixCents de sempre, só dos itens.
  assert.match(tela, /const pixCents = lines\.reduce\(\(s, l\) => s \+ unitPriceFor\(l, "pix"\) \* l\.qty, 0\);/);
  assert.doesNotMatch(resumo, /shippingCents|totalCents|cardCents|reduce\(/);
  assert.match(
    resumo,
    /className="mt-3 flex min-h-11 w-full items-center justify-between gap-2 rounded-\[10px\] border-2 border-\[#3a3a42\] bg-surface px-3 text-left text-sm text-white"/,
  );
  // A 320, o valor e o "no Pix" não quebram no meio, e o Ver fica inteiro.
  assert.match(resumo, /<span className="whitespace-nowrap">\s*<span className="font-semibold">\{brl\(pixCents\)\}/);
  assert.match(resumo, /<span className="inline-flex shrink-0 items-center gap-0\.5 text-brand-soft">/);
});

test("Ver e Fechar, com a seta e o aria da lista", () => {
  assert.match(
    resumo,
    /onClick=\{\(\) => setSummaryOpen\(\(v\) => !v\)\}\s+aria-expanded=\{summaryOpen\}\s+aria-controls="checkout-resumo-itens"/,
  );
  assert.match(resumo, /\{summaryOpen \? "Fechar" : "Ver"\}/);
  assert.match(resumo, /\{summaryOpen \? <ChevronUp size=\{16\} aria-hidden \/> : <ChevronDown size=\{16\} aria-hidden \/>\}/);
});

test("aberto: a mesma lista da barra e o Editar carrinho", () => {
  assert.match(resumo, /\{summaryOpen && \(\s*<div id="checkout-resumo-itens"/);
  assert.match(resumo, /<ul className="max-h-\[40vh\] space-y-2 overflow-y-auto text-sm">\{itemRows\}<\/ul>/);
  assert.match(resumo, /href="\/carrinho"\s+className="inline-flex min-h-11 items-center text-sm text-brand-soft underline underline-offset-4"\s*>\s*Editar carrinho/);
});

test("fecha quando um campo ganha foco, como a barra", () => {
  const foco = tela.slice(tela.indexOf("onFocusCapture={(e) => {"), tela.indexOf("onSubmit={(e) => {"));
  assert.match(foco, /setBarItems\(false\);\s+setSummaryOpen\(false\);/);
});

test("o aviso do COMPRAR AGORA: só com o sinal, em cima da lista, com o texto do Designer", () => {
  assert.ok(resumo.includes(AVISO));
  assert.match(resumo, /\{othersNote && \(\s*<p role="status"[^>]*>\s*O carrinho já tinha/);
  assert.ok(resumo.indexOf(AVISO) < resumo.indexOf("{itemRows}"), "em cima da lista");
  assert.match(
    tela,
    /useEffect\(\(\) => \{\s+if \(takeBuyNowWithOthers\(\)\) \{\s+setOthersNote\(true\);\s+setSummaryOpen\(true\);\s+\}\s+\}, \[\]\);/,
  );
  // Fechado por padrão.
  assert.match(tela, /const \[summaryOpen, setSummaryOpen\] = useState\(false\);/);
  assert.match(tela, /const \[othersNote, setOthersNote\] = useState\(false\);/);
});

test("o sinal: só com outro item no carrinho, e só uma vez", () => {
  const m = sessao();
  markBuyNowWithOthers([], "a");
  assert.equal(m.size, 0, "carrinho vazio");
  markBuyNowWithOthers([{ sku: "a" }], "a");
  assert.equal(m.size, 0, "só o mesmo item");
  markBuyNowWithOthers([{ sku: "a" }, { sku: "b" }], "a");
  assert.equal(m.get(BUY_NOW_OTHERS_KEY), "1");
  assert.equal(BUY_NOW_OTHERS_KEY, "comprar-agora-com-outros");
  assert.equal(takeBuyNowWithOthers(), true);
  assert.equal(takeBuyNowWithOthers(), false, "recarregar não abre de novo");
  markBuyNowWithOthers([{ sku: "b" }], "a");
  assert.equal(takeBuyNowWithOthers(), true, "um outro item já basta");
  delete globalThis.sessionStorage;
  assert.equal(takeBuyNowWithOthers(), false, "sem sessionStorage não quebra");
  assert.doesNotThrow(() => markBuyNowWithOthers([{ sku: "b" }], "a"));
});

test("a carta e o selado gravam o sinal antes de abrir o checkout, sem mexer no carrinho", () => {
  const cartaCompra = carta.match(/const buyNow = async \(\) => \{[\s\S]*?\n  \};/)[0];
  assert.match(cartaCompra, /markBuyNowWithOthers\(lines, item\.sku\);\s+router\.push\("\/checkout"\);/);
  const seladoCompra = selado.match(/const buyNow = \(\) => \{[\s\S]*?\n  \};/)[0];
  assert.match(
    seladoCompra,
    /markBuyNowWithOthers\(lines, \(kit \? kitToCartLine\(item, kit, item\.stockLeft\) : sealedToCartLine\(item, item\.stockLeft\)\)\.sku\);\s+router\.push\("\/checkout"\);/,
  );
  for (const f of [carta, selado]) {
    assert.match(f, /import \{ markBuyNowWithOthers \} from "@\/lib\/buy-now-others";/);
  }
  // O COMPRAR AGORA segue com o ensure: mantém o carrinho e não soma de novo.
  assert.match(carta, /\(origin === BUY_NOW_LIST \? ensure : add\)\(line, qty\)/);
  assert.match(selado, /const put = origin === BUY_NOW_LIST \? ensure : add;/);
});

test("checkout: nada de evento novo no resumo", () => {
  assert.doesNotMatch(resumo, /track[A-Z]|gtag|fbq|BarViewEvent/);
});
