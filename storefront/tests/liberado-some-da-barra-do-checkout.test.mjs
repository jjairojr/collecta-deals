import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 256 (G789): no checkout do celular, na Entrega e antes de escolher o frete, o
// "liberado" aparecia na caixa do topo e na nota da barra fixa. Com a caixa à vista, a nota
// fica só com "no Pix"; com a caixa fora da tela, volta o "no Pix · frete grátis liberado".
// QA G788: começar "fora de vista" e esperar o observer pisca no 1º quadro; no checkout a
// caixa do topo já está à vista ao abrir.
// QA G789 (a454667, 18/18): voltar pelo app com o checkout rolado ainda piscava 1 quadro.

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const topo = await import("../lib/barra-frete-topo.ts");
const { watchTopPhrase } = topo;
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
function fakeWin() {
  const on = new Map();
  return {
    on,
    addEventListener(type, fn) {
      on.set(type, [...(on.get(type) ?? []), fn]);
    },
    removeEventListener(type, fn) {
      on.set(type, (on.get(type) ?? []).filter((f) => f !== fn));
    },
    emit(type) {
      for (const fn of on.get(type) ?? []) fn();
    },
  };
}
// Tela de 390 x 844; a barra tem 96px e começa em 748.
const el = (top, height) => {
  const box = { top, height };
  return { box, getBoundingClientRect: () => ({ top: box.top, bottom: box.top + box.height, height: box.height }) };
};
const phraseAt = (top) => el(top, 18);
const barOf = (h = 96, top = 844 - h) => ({ ...el(top, h), offsetHeight: h });

// requestAnimationFrame de mentira: o teste anda um quadro por vez.
function fakeFrames() {
  const pending = new Map();
  let next = 0;
  return {
    pending,
    request(cb) {
      next += 1;
      pending.set(next, cb);
      return next;
    },
    cancel(id) {
      pending.delete(id);
    },
    step() {
      const cbs = [...pending.values()];
      pending.clear();
      for (const cb of cbs) cb();
      return cbs.length;
    },
  };
}

test("abrir com a caixa do topo à vista: avisa na hora, antes de qualquer observer ou rolagem", () => {
  // Na 66dafcb nada era avisado aqui: a nota dizia "liberado" até o observer responder.
  const { IO, made } = fakeIO();
  const got = [];
  watchTopPhrase(phraseAt(180), barOf(), (...a) => got.push(a), IO, fakeWin());
  assert.deepEqual(got, [[true, "inicio"]]);
  assert.equal(made.length, 1);
  assert.equal(made[0].seen.length, 1);
});

test("a rolagem mede de novo na hora; o observer também, sem confiar no isIntersecting", () => {
  const { IO, made } = fakeIO();
  const win = fakeWin();
  const p = phraseAt(180);
  const got = [];
  watchTopPhrase(p, barOf(), (...a) => got.push(a), IO, win);
  p.box.top = -30; // rolou: a caixa saiu pelo alto
  win.emit("scroll");
  p.box.top = 120; // voltou
  win.emit("resize");
  p.box.top = 760; // atrás da barra
  made[0].fire(true);
  assert.deepEqual(got, [
    [true, "inicio"],
    [false, "rolagem"],
    [true, "rolagem"],
    [false, "observer"],
  ]);
});

test("voltar pelo app com o checkout rolado: a rolagem devolvida é medida no 1º quadro, sem esperar o evento", () => {
  // QA G789 (a454667, 18/18): o checkout monta em y=0 (caixa do topo à vista, nota "no Pix") e
  // o navegador devolve a rolagem (y=400) logo depois. O evento de rolagem da janela só chega no
  // quadro seguinte; o rAF do mesmo quadro já vê a caixa fora da tela e acerta antes da pintura.
  const { IO } = fakeIO();
  const win = fakeWin();
  const frames = fakeFrames();
  const p = phraseAt(180);
  const got = [];
  watchTopPhrase(p, barOf(), (...a) => got.push(a), IO, win, frames);
  assert.deepEqual(got, [[true, "inicio"]]);
  p.box.top = -220; // rolagem devolvida, sem evento de rolagem
  assert.equal(frames.step(), 1);
  assert.deepEqual(got, [
    [true, "inicio"],
    [false, "quadro"],
  ]);
  // O evento da janela que chega depois só confirma.
  win.emit("scroll");
  assert.deepEqual(got.at(-1), [false, "rolagem"]);
});

test("os quadros medem por ~0,5 s e param sozinhos, ou ao parar de olhar", () => {
  const { SETTLE_FRAMES, settleFrames } = topo;
  assert.equal(SETTLE_FRAMES, 30);
  const { IO } = fakeIO();
  const frames = fakeFrames();
  const got = [];
  watchTopPhrase(phraseAt(180), barOf(), (...a) => got.push(a), IO, fakeWin(), frames);
  let n = 0;
  while (frames.step()) n += 1;
  assert.equal(n, SETTLE_FRAMES);
  assert.equal(got.filter(([, s]) => s === "quadro").length, SETTLE_FRAMES);
  // Parar no meio cancela o próximo quadro.
  const f2 = fakeFrames();
  const got2 = [];
  const stop = watchTopPhrase(phraseAt(180), barOf(), (...a) => got2.push(a), IO, fakeWin(), f2);
  f2.step();
  stop();
  assert.equal(f2.pending.size, 0);
  assert.equal(f2.step(), 0);
  assert.equal(got2.length, 2);
  // Sem requestAnimationFrame (servidor, Node): nada de quadro, e parar não quebra.
  assert.equal(typeof globalThis.requestAnimationFrame, "undefined");
  assert.doesNotThrow(settleFrames(() => {}, undefined));
  // Sem observer ou sem a frase, nenhum quadro é pedido.
  const f3 = fakeFrames();
  watchTopPhrase(null, barOf(), () => {}, IO, fakeWin(), f3);
  assert.equal(f3.pending.size, 0);
});

test("a conta usa o alto da barra medido na hora: 2 andares a 320 e barra subida pelo teclado", () => {
  const { topPhraseInView } = topo;
  assert.equal(typeof topPhraseInView, "function");
  // Barra de 1 andar (96px, alto em 748): frase em 700 está à vista.
  assert.equal(topPhraseInView(phraseAt(700), barOf(96)), true);
  // A 320, barra de 2 andares (156px, alto em 688): a mesma frase fica atrás da barra.
  assert.equal(topPhraseInView(phraseAt(700), barOf(156)), false);
  // Barra subida pelo teclado (alto em 400): frase em 420 está atrás dela.
  assert.equal(topPhraseInView(phraseAt(420), barOf(96, 400)), false);
  assert.equal(topPhraseInView(phraseAt(380), barOf(96, 400)), true);
  // Acima da tela, ou sem altura: fora.
  assert.equal(topPhraseInView(phraseAt(-18), barOf()), false);
  assert.equal(topPhraseInView(el(300, 0), barOf()), false);
});

test("computador (barra com lg:hidden, sem altura): fora de vista, a nota fica como hoje", () => {
  const { topPhraseInView } = topo;
  assert.equal(topPhraseInView(phraseAt(180), { ...el(0, 0), offsetHeight: 0 }), false);
});

test("a área do observer desconta a altura da barra fixa", () => {
  const { IO, made } = fakeIO();
  watchTopPhrase(phraseAt(180), barOf(), () => {}, IO, fakeWin());
  assert.deepEqual(made[0].opts, { root: null, threshold: 0, rootMargin: "0px 0px -96px 0px" });
});

test("sem observer, sem frase ou sem barra: fora de vista, a nota fica como hoje", () => {
  for (const [p, b, io] of [
    [phraseAt(180), barOf(), undefined],
    [null, barOf(), fakeIO().IO],
    [phraseAt(180), null, fakeIO().IO],
  ]) {
    const got = [];
    const win = fakeWin();
    const stop = watchTopPhrase(p, b, (...a) => got.push(a), io, win);
    assert.deepEqual(got, [[false, "inicio"]]);
    assert.equal(win.on.size, 0);
    assert.doesNotThrow(stop);
  }
});

test("parar desliga o observer e os ouvintes de rolagem e de tamanho", () => {
  const { IO, made } = fakeIO();
  const win = fakeWin();
  const got = [];
  const stop = watchTopPhrase(phraseAt(180), barOf(), (...a) => got.push(a), IO, win);
  assert.equal(win.on.get("scroll")?.length, 1);
  assert.equal(win.on.get("resize")?.length, 1);
  stop();
  assert.equal(made[0].off, true);
  assert.equal(win.on.get("scroll").length, 0);
  assert.equal(win.on.get("resize").length, 0);
  win.emit("scroll");
  assert.equal(got.length, 1);
});

test("o texto da nota sai das mesmas funções: só escolhe qual delas vale", () => {
  // Liberado, Pix, sem frete escolhido: fora de vista diz "liberado"; à vista, a nota de sempre.
  assert.equal(checkoutBarUnlockedNote("pix", false, 300, 33540), "no Pix · frete grátis liberado");
  assert.equal(checkoutBarNote("pix", 6, true, false), "no Pix");
});

test("o checkout mede antes da pintura e refaz quando a barra monta depois (risco 1 do CEO)", () => {
  const src = read("components/checkout/CheckoutView.tsx");
  const inicio = src.indexOf("const [topInView, setTopInView] = useState(false);");
  assert.ok(inicio > 0);
  const bloco = src.slice(inicio, src.indexOf("const itemRows =", inicio));
  // Na 66dafcb era useEffect (depois da pintura) e só a frase entrava na comparação.
  assert.match(bloco, /useLayoutEffect\(\(\) => \{\s*const phrase = topPhrase\.current;\s*const bar = payBar\.current;/);
  assert.doesNotMatch(bloco, /useEffect\(\(\) => \{\s*const phrase/);
  assert.match(bloco, /if \(w && w\.phrase === phrase && w\.bar === bar\) \{\s*return;/);
  assert.match(bloco, /watchedTop\.current = \{ phrase, bar, stop: watchTopPhrase\(phrase, bar, show\) \};/);
  // QA G789: o rAF dos primeiros quadros ("quadro") também acerta antes da pintura.
  assert.match(bloco, /if \(source === "rolagem" \|\| source === "quadro"\) \{\s*flushSync\(\(\) => setTopInView\(inView\)\);/);
  // A barra é declarada antes, então o efeito sempre lê o ref dela.
  assert.ok(src.indexOf("const payBar = useRef<HTMLDivElement>(null);") < inicio);
});

test("o checkout liga a frase da caixa do topo à nota da barra", () => {
  const src = read("components/checkout/CheckoutView.tsx");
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
