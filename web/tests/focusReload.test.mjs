import assert from "node:assert/strict";
import { test } from "node:test";
import { FOCUS_GAP_MS, onFocusBack } from "../src/focusReload.ts";

// Uma janela e um documento de mentira, com relógio na mão.
function page() {
  const win = new EventTarget();
  const doc = new EventTarget();
  doc.visibilityState = "visible";
  let clock = 1_000_000;
  let reads = 0;
  const stop = onFocusBack(() => (reads += 1), { win, doc, now: () => clock });
  const back = () => {
    win.dispatchEvent(new Event("focus"));
    doc.dispatchEvent(new Event("visibilitychange"));
  };
  return {
    win,
    doc,
    stop,
    back,
    wait: (ms) => (clock += ms),
    reads: () => reads,
  };
}

test("voltar à aba dispara focus e visibilitychange: só uma leitura", () => {
  const p = page();
  p.wait(FOCUS_GAP_MS);
  p.back();
  assert.equal(p.reads(), 1);
});

test("voltar logo depois de abrir a tela não baixa de novo", () => {
  const p = page();
  p.wait(2_000);
  p.back();
  assert.equal(p.reads(), 0);
});

test("duas voltas com o intervalo mínimo entre elas: duas leituras", () => {
  const p = page();
  p.wait(FOCUS_GAP_MS);
  p.back();
  p.wait(FOCUS_GAP_MS - 1);
  p.back();
  assert.equal(p.reads(), 1);
  p.wait(1);
  p.back();
  assert.equal(p.reads(), 2);
});

test("aba escondida não lê, e a volta seguinte lê", () => {
  const p = page();
  p.wait(FOCUS_GAP_MS);
  p.doc.visibilityState = "hidden";
  p.doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(p.reads(), 0);
  p.doc.visibilityState = "visible";
  p.back();
  assert.equal(p.reads(), 1);
});

test("depois de tirar as escutas, nada lê", () => {
  const p = page();
  p.stop();
  p.wait(FOCUS_GAP_MS * 3);
  p.back();
  assert.equal(p.reads(), 0);
});
