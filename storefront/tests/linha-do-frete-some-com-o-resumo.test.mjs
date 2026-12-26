import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

// G788 (lote 256): no carrinho do celular, a linha do frete da barra fixa (G529) some enquanto a
// frase do Resumo está na tela acima da barra. Vale para "Faltam R$ X" e para o liberado.
// QA G788 (d61612a, 72/72): abrir com o Resumo à vista mostrava as duas frases no 1º quadro.
// QA G788 (5ec40a6, 36/36): voltar pelo app com a página rolada ainda piscava 1 quadro.
const mod = await import("../lib/barra-frete-resumo.ts");
const { BAR_LINE_PX, watchSummaryPhrase } = mod;
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

// IntersectionObserver de mentira: guarda as opções e deixa o teste disparar o aviso.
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
// Janela de mentira: guarda os ouvintes de rolagem e de tamanho.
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
// Tela de 390 x 844; a barra com a linha tem 110px, então começa em 734.
const el = (top, height) => {
  const box = { top, height };
  return { box, getBoundingClientRect: () => ({ top: box.top, bottom: box.top + box.height, height: box.height }) };
};
const phraseAt = (top) => el(top, 20);
const barOf = (h = 110) => ({ ...el(844 - h, h), offsetHeight: h });
const line = (hidden = false) => ({ hidden });

test("abrir com a frase do Resumo à vista: avisa na hora, antes de qualquer observer ou rolagem", () => {
  // Na d61612a nada era avisado aqui: a linha aparecia junto com a frase até o observer responder.
  const { IO, made } = fakeIO();
  const calls = [];
  watchSummaryPhrase(phraseAt(500), barOf(), line(), (...a) => calls.push(a), IO, fakeWin());
  assert.deepEqual(calls, [[true, "inicio"]]);
  assert.equal(made.length, 1);
  // Abaixo da barra (carrinho curto aberto no topo, frase atrás da barra): fora, linha à vista.
  const calls2 = [];
  watchSummaryPhrase(phraseAt(760), barOf(), line(), (...a) => calls2.push(a), IO, fakeWin());
  assert.deepEqual(calls2, [[false, "inicio"]]);
});

test("a rolagem mede de novo na hora; o observer também, sem confiar no isIntersecting", () => {
  const { IO, made } = fakeIO();
  const win = fakeWin();
  const p = phraseAt(500);
  const calls = [];
  watchSummaryPhrase(p, barOf(), line(), (...a) => calls.push(a), IO, win);
  p.box.top = 900; // rolou para cima: a frase saiu por baixo
  win.emit("scroll");
  p.box.top = 300; // voltou
  win.emit("resize");
  p.box.top = -40; // passou do alto da tela
  made[0].fire(true);
  assert.deepEqual(calls, [
    [true, "inicio"],
    [false, "rolagem"],
    [true, "rolagem"],
    [false, "observer"],
  ]);
});

// requestAnimationFrame de mentira: guarda os pedidos e deixa o teste rodar um quadro.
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

test("voltar pelo app com a página rolada: a rolagem devolvida é medida no 1º quadro, sem esperar o evento", () => {
  // QA G788 (5ec40a6, 36/36): a página monta em y=0 (frase atrás da barra, linha à vista) e o
  // navegador devolve a rolagem logo depois. O evento de rolagem da janela só chega no quadro
  // seguinte; o rAF do mesmo quadro já vê a frase acima da barra e acerta antes da pintura.
  const { IO } = fakeIO();
  const win = fakeWin();
  const frames = fakeFrames();
  const p = phraseAt(760);
  const calls = [];
  watchSummaryPhrase(p, barOf(), line(), (...a) => calls.push(a), IO, win, frames);
  assert.deepEqual(calls, [[false, "inicio"]]);
  p.box.top = 300; // rolagem devolvida, sem evento de rolagem
  assert.equal(frames.step(), 1);
  assert.deepEqual(calls, [
    [false, "inicio"],
    [true, "quadro"],
  ]);
  // O evento da janela que chega depois só confirma.
  win.emit("scroll");
  assert.deepEqual(calls.at(-1), [true, "rolagem"]);
});

test("os quadros medem por ~0,5 s e param sozinhos, ou ao parar de olhar", () => {
  const { SETTLE_FRAMES, settleFrames } = mod;
  assert.equal(SETTLE_FRAMES, 30);
  const { IO } = fakeIO();
  const frames = fakeFrames();
  const calls = [];
  watchSummaryPhrase(phraseAt(500), barOf(), line(), (...a) => calls.push(a), IO, fakeWin(), frames);
  let n = 0;
  while (frames.step()) n += 1;
  assert.equal(n, SETTLE_FRAMES);
  assert.equal(calls.filter(([, s]) => s === "quadro").length, SETTLE_FRAMES);
  // Parar no meio cancela o próximo quadro.
  const f2 = fakeFrames();
  const calls2 = [];
  const stop = watchSummaryPhrase(phraseAt(500), barOf(), line(), (...a) => calls2.push(a), IO, fakeWin(), f2);
  f2.step();
  stop();
  assert.equal(f2.pending.size, 0);
  assert.equal(f2.step(), 0);
  assert.equal(calls2.length, 2);
  // Sem requestAnimationFrame (servidor, Node): nada de quadro, e parar não quebra.
  assert.equal(typeof globalThis.requestAnimationFrame, "undefined");
  assert.doesNotThrow(settleFrames(() => {}, undefined));
  // Sem IntersectionObserver ou sem a frase, nenhum quadro é pedido.
  const f3 = fakeFrames();
  watchSummaryPhrase(null, barOf(), line(), () => {}, IO, fakeWin(), f3);
  assert.equal(f3.pending.size, 0);
});

test("a conta: um pedaço da frase acima da barra basta; atrás da barra ou acima da tela, fora", () => {
  const { phraseAboveBar } = mod;
  assert.equal(typeof phraseAboveBar, "function");
  assert.equal(phraseAboveBar({ top: 720, bottom: 740, height: 20 }, 734), true);
  assert.equal(phraseAboveBar({ top: 734, bottom: 754, height: 20 }, 734), false);
  assert.equal(phraseAboveBar({ top: -20, bottom: 0, height: 20 }, 734), false);
  assert.equal(phraseAboveBar({ top: -19, bottom: 1, height: 20 }, 734), true);
  assert.equal(phraseAboveBar({ top: 300, bottom: 300, height: 0 }, 734), false);
});

test("com a linha escondida a barra fica 26px mais baixa, e a conta usa o alto com a linha", () => {
  const { summaryInView } = mod;
  assert.equal(typeof summaryInView, "function");
  assert.equal(BAR_LINE_PX, 26);
  assert.match(le("app/globals.css"), /body:has\(\.barra-fixa-alta\) \{\s*--barra-fixa-linha: 26px;/);
  // Barra escondida: 84px, começa em 760. A frase em 740 está atrás da barra com a linha (734).
  assert.equal(summaryInView(phraseAt(740), barOf(84), line(true)), false);
  assert.equal(summaryInView(phraseAt(710), barOf(84), line(true)), true);
  assert.equal(summaryInView(phraseAt(740), barOf(110), line(false)), false);
  // A margem do observer também é a da barra com a linha.
  const { IO, made } = fakeIO();
  watchSummaryPhrase(phraseAt(500), barOf(110), line(false), () => {}, IO, fakeWin());
  watchSummaryPhrase(phraseAt(500), barOf(84), line(true), () => {}, IO, fakeWin());
  assert.deepEqual(made[0].opts, { root: null, threshold: 0, rootMargin: "0px 0px -110px 0px" });
  assert.equal(made[1].opts.rootMargin, "0px 0px -110px 0px");
});

test("computador (barra com lg:hidden, sem altura): fora de vista, a linha fica como antes", () => {
  const { summaryInView } = mod;
  const bar = { ...el(0, 0), offsetHeight: 0 };
  assert.equal(summaryInView(phraseAt(300), bar, line()), false);
});

test("sem IntersectionObserver, ou sem frase, barra ou linha: a linha fica à vista e nada é olhado", () => {
  for (const [p, b, l, IO] of [
    [phraseAt(500), barOf(), line(), undefined],
    [null, barOf(), line(), fakeIO().IO],
    [phraseAt(500), null, line(), fakeIO().IO],
    [phraseAt(500), barOf(), null, fakeIO().IO],
  ]) {
    const calls = [];
    const win = fakeWin();
    const stop = watchSummaryPhrase(p, b, l, (...a) => calls.push(a), IO, win);
    assert.deepEqual(calls, [[false, "inicio"]]);
    assert.equal(win.on.size, 0);
    assert.doesNotThrow(stop);
  }
  // O padrão é o do navegador; no Node não existe, então cai no "à vista".
  assert.equal(typeof globalThis.IntersectionObserver, "undefined");
  const calls = [];
  watchSummaryPhrase(phraseAt(500), barOf(), line(), (...a) => calls.push(a));
  assert.deepEqual(calls, [[false, "inicio"]]);
});

test("parar desliga o observer e os ouvintes de rolagem e de tamanho", () => {
  const { IO, made } = fakeIO();
  const win = fakeWin();
  const calls = [];
  const stop = watchSummaryPhrase(phraseAt(500), barOf(), line(), (...a) => calls.push(a), IO, win);
  assert.equal(win.on.get("scroll")?.length, 1);
  assert.equal(win.on.get("resize")?.length, 1);
  stop();
  assert.equal(made[0].off, true);
  assert.equal(win.on.get("scroll").length, 0);
  assert.equal(win.on.get("resize").length, 0);
  win.emit("scroll");
  assert.equal(calls.length, 1);
});

test("o carrinho mede antes da pintura (useLayoutEffect) e acerta a rolagem antes do quadro", () => {
  const tela = le("components/cart/CartView.tsx");
  const inicio = tela.indexOf("const [summaryInView, setSummaryInView] = useState(false);");
  assert.ok(inicio > 0);
  const bloco = tela.slice(inicio, tela.indexOf("const banner =", inicio));
  // Na d61612a era useEffect: depois da pintura.
  assert.match(bloco, /useLayoutEffect\(\(\) => \{\s*const phrase = document\.querySelector\("\[data-frete-resumo\]"\);/);
  assert.doesNotMatch(bloco, /useEffect\(\(\) => \{\s*const phrase/);
  assert.match(bloco, /const bar = line\?\.closest<HTMLElement>\("\.barra-fixa"\) \?\? null;/);
  assert.match(bloco, /w\.phrase === phrase && w\.line === line && w\.bar === bar/);
  // QA G788 (5ec40a6): os primeiros quadros ("quadro") também acertam antes da pintura.
  assert.match(bloco, /if \(source === "rolagem" \|\| source === "quadro"\) \{\s*flushSync\(\(\) => setSummaryInView\(inView\)\);/);
  assert.match(bloco, /watchSummaryPhrase\(phrase, bar, line, show\)/);
  assert.match(tela, /import \{ flushSync \} from "react-dom";/);
});

test("o carrinho só põe hidden na linha: classe, texto e valor iguais", () => {
  const tela = le("components/cart/CartView.tsx");
  assert.match(
    tela,
    // G244: no computador a linha fica sempre fora da barra (lg:hidden).
    /<p data-linha-frete-barra className="barra-fixa-alta mb-2 text-\[12px\] font-bold leading-\[18px\] text-white lg:hidden" hidden=\{summaryInView\}>/,
  );
  // Os dois estados da linha estão no mesmo <p>, então o liberado segue a mesma regra.
  const linha = tela.slice(tela.indexOf("<p data-linha-frete-barra"), tela.indexOf("</p>", tela.indexOf("<p data-linha-frete-barra")));
  assert.match(linha, /✓ Frete grátis liberado/);
  assert.match(linha, /Faltam <span className="text-brand">\{barLine\.amount\}<\/span> para o frete grátis/);
});

test("a frase marcada é a da caixa do Resumo, nos reais e nos boosters, e não a do envelope", () => {
  const tela = le("components/cart/CartView.tsx");
  const marcadas = [...tela.matchAll(/<p data-frete-resumo className="text-\[13px\] text-white">\s*\{([^\n]+)/g)].map((m) => m[1]);
  assert.equal(marcadas.length, 2);
  assert.ok(marcadas.some((m) => m.includes("Frete grátis liberado ${FREE_OPTION}.") && m.includes("Faltam ${missing} para o frete grátis.")));
  assert.ok(marcadas.some((m) => m.includes("Frete grátis liberado ${FREE_OPTION}.") && m.includes("boosterMissingNote(missing)")));
  assert.match(tela, /<p className="text-\[13px\] text-white">\{ENVELOPE_NOTE\}<\/p>/);
});
