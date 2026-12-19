import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

// G788 (lote 256): no carrinho do celular, a linha do frete da barra fixa (G529) some enquanto a
// frase do Resumo está na tela acima da barra. Vale para "Faltam R$ X" e para o liberado.
const { BAR_LINE_PX, watchSummaryPhrase } = await import("../lib/barra-frete-resumo.ts");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

// IntersectionObserver de mentira: guarda as opções e deixa o teste dizer se a frase entrou.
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
      this.cb([{ isIntersecting, target: this.seen[0] }], this);
    }
  }
  return { IO, made };
}
const phrase = { tag: "p" };
const bar = (h) => ({ offsetHeight: h });
const line = (hidden = false) => ({ hidden });

test("frase do Resumo na área acima da barra: a linha some; fora: volta", () => {
  const { IO, made } = fakeIO();
  const calls = [];
  watchSummaryPhrase(phrase, bar(110), line(), (v) => calls.push(v), IO);
  assert.equal(made.length, 1);
  assert.deepEqual(made[0].seen, [phrase]);
  made[0].fire(true);
  made[0].fire(false);
  made[0].fire(true);
  assert.deepEqual(calls, [true, false, true]);
});

test("a área desconta a barra com a linha à vista, também se ela já estiver escondida", () => {
  const { IO, made } = fakeIO();
  watchSummaryPhrase(phrase, bar(110), line(false), () => {}, IO);
  assert.deepEqual(made[0].opts, { root: null, threshold: 0, rootMargin: "0px 0px -110px 0px" });
  // Escondida, a barra mede 26px a menos; a conta usa a altura com a linha, para não piscar.
  watchSummaryPhrase(phrase, bar(84), line(true), () => {}, IO);
  assert.equal(made[1].opts.rootMargin, "0px 0px -110px 0px");
  assert.equal(BAR_LINE_PX, 26);
  assert.match(le("app/globals.css"), /body:has\(\.barra-fixa-alta\) \{\s*--barra-fixa-linha: 26px;/);
});

test("sem IntersectionObserver, ou sem frase, barra ou linha: a linha fica à vista", () => {
  for (const [p, b, l, IO] of [
    [phrase, bar(110), line(), undefined],
    [null, bar(110), line(), fakeIO().IO],
    [phrase, null, line(), fakeIO().IO],
    [phrase, bar(110), null, fakeIO().IO],
  ]) {
    const calls = [];
    const stop = watchSummaryPhrase(p, b, l, (v) => calls.push(v), IO);
    assert.deepEqual(calls, [false]);
    assert.doesNotThrow(stop);
  }
  // O padrão é o do navegador; no Node não existe, então cai no "à vista".
  assert.equal(typeof globalThis.IntersectionObserver, "undefined");
  const calls = [];
  watchSummaryPhrase(phrase, bar(110), line(), (v) => calls.push(v));
  assert.deepEqual(calls, [false]);
});

test("parar desliga o observer", () => {
  const { IO, made } = fakeIO();
  const stop = watchSummaryPhrase(phrase, bar(110), line(), () => {}, IO);
  stop();
  assert.equal(made[0].off, true);
});

test("o carrinho só põe hidden na linha: classe, texto e valor iguais, e começa à vista", () => {
  const tela = le("components/cart/CartView.tsx");
  assert.match(tela, /const \[summaryInView, setSummaryInView\] = useState\(false\);/);
  assert.match(
    tela,
    /<p data-linha-frete-barra className="barra-fixa-alta mb-2 text-\[12px\] font-bold leading-\[18px\] text-white" hidden=\{summaryInView\}>/,
  );
  // Os dois estados da linha estão no mesmo <p>, então o liberado segue a mesma regra.
  const linha = tela.slice(tela.indexOf("<p data-linha-frete-barra"), tela.indexOf("</p>", tela.indexOf("<p data-linha-frete-barra")));
  assert.match(linha, /✓ Frete grátis liberado/);
  assert.match(linha, /Faltam <span className="text-brand">\{barLine\.amount\}<\/span> para o frete grátis/);
  // O observer olha a frase marcada e mede a barra fixa da própria linha.
  assert.match(tela, /document\.querySelector\("\[data-frete-resumo\]"\)/);
  assert.match(tela, /line\?\.closest<HTMLElement>\("\.barra-fixa"\)/);
  assert.match(tela, /watchSummaryPhrase\(phrase, bar, line, setSummaryInView\)/);
});

test("a frase marcada é a da caixa do Resumo, nos reais e nos boosters, e não a do envelope", () => {
  const tela = le("components/cart/CartView.tsx");
  const marcadas = [...tela.matchAll(/<p data-frete-resumo className="text-\[13px\] text-white">\s*\{([^\n]+)/g)].map((m) => m[1]);
  assert.equal(marcadas.length, 2);
  assert.ok(marcadas.some((m) => m.includes("Frete grátis liberado ${FREE_OPTION}.") && m.includes("Faltam ${missing} para o frete grátis.")));
  assert.ok(marcadas.some((m) => m.includes("Frete grátis liberado ${FREE_OPTION}.") && m.includes("boosterMissingNote(missing)")));
  assert.match(tela, /<p className="text-\[13px\] text-white">\{ENVELOPE_NOTE\}<\/p>/);
});
