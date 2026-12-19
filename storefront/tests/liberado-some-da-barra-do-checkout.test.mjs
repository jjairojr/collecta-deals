import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 256 (G789): no checkout do celular, na Entrega e antes de escolher o frete, o
// "liberado" aparecia na caixa do topo e na nota da barra fixa. Com a caixa à vista, a nota
// fica só com "no Pix"; com a caixa fora da tela, volta o "no Pix · frete grátis liberado".

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const { watchTopPhrase } = await import("../lib/barra-frete-topo.ts");
const { checkoutBarUnlockedNote } = await import("../lib/free-shipping.ts");
const { checkoutBarNote } = await import("../lib/checkout.ts");

function fakeIO() {
  const made = [];
  class IO {
    constructor(cb, opts) {
      this.cb = cb;
      this.opts = opts;
      this.seen = [];
      this.off = false;
      made.push(this);
    }
    observe(el) {
      this.seen.push(el);
    }
    disconnect() {
      this.off = true;
    }
    fire(isIntersecting) {
      this.cb([{ isIntersecting }]);
    }
  }
  return { IO, made };
}

const phrase = { tag: "p" };
const bar = { offsetHeight: 96 };

test("a frase entra e sai de vista, e o aviso segue a ordem", () => {
  const { IO, made } = fakeIO();
  const got = [];
  watchTopPhrase(phrase, bar, (v) => got.push(v), IO);
  assert.equal(made.length, 1);
  assert.deepEqual(made[0].seen, [phrase]);
  made[0].fire(true);
  made[0].fire(false);
  made[0].fire(true);
  assert.deepEqual(got, [true, false, true]);
});

test("a área olhada desconta a altura da barra fixa", () => {
  const { IO, made } = fakeIO();
  watchTopPhrase(phrase, bar, () => {}, IO);
  assert.deepEqual(made[0].opts, { root: null, threshold: 0, rootMargin: "0px 0px -96px 0px" });
});

test("sem observer, sem frase ou sem barra: fora de vista, a nota fica como hoje", () => {
  for (const [p, b, io] of [
    [phrase, bar, undefined],
    [null, bar, fakeIO().IO],
    [phrase, null, fakeIO().IO],
  ]) {
    const got = [];
    const stop = watchTopPhrase(p, b, (v) => got.push(v), io);
    assert.deepEqual(got, [false]);
    assert.doesNotThrow(stop);
  }
});

test("parar desliga o observer", () => {
  const { IO, made } = fakeIO();
  const stop = watchTopPhrase(phrase, bar, () => {}, IO);
  stop();
  assert.equal(made[0].off, true);
});

test("o texto da nota sai das mesmas funções: só escolhe qual delas vale", () => {
  // Liberado, Pix, sem frete escolhido: fora de vista diz "liberado"; à vista, a nota de sempre.
  assert.equal(checkoutBarUnlockedNote("pix", false, 300, 33540), "no Pix · frete grátis liberado");
  assert.equal(checkoutBarNote("pix", 6, true, false), "no Pix");
});

test("o checkout liga a frase da caixa do topo à nota da barra", () => {
  const src = read("components/checkout/CheckoutView.tsx");
  assert.match(src, /const \[topInView, setTopInView\] = useState\(false\);/);
  assert.match(src, /watchTopPhrase\(phrase, payBar\.current, setTopInView\)/);
  assert.match(
    src,
    /\(topInView \? null : checkoutBarUnlockedNote\(payment, !!chosen, freeShippingMinBRL, pixCents\)\) \?\?\s*checkoutBarNote\(/,
  );
  // Só a caixa do topo (a do celular, fora da Revisão) é olhada; a do resumo não.
  const top = src.match(/freeBar && step !== STEP_REVIEW && \(\s*<FreeShippingNudgeBar\s+bar=\{freeBar\}\s+pix\s+track="bg-outline"\s+phraseRef=\{topPhrase\}/);
  assert.ok(top, "a caixa do topo passa phraseRef");
  assert.equal(src.match(/phraseRef=\{topPhrase\}/g).length, 1);
  const nudge = read("components/cart/FreeShippingNudge.tsx");
  assert.match(nudge, /<p ref=\{phraseRef\} className="text-\[13px\] leading-snug text-white">/);
});
